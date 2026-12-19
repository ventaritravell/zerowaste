/**
 * What's on the shelf right now, estimated from deliveries, the bin log and how fast each product is used.
 * Every delivery is its own box (batch) with its own ripe date and its own "goes off" date. Use comes out of
 * the oldest box first, the way it should (first in, first out); thrown-out food comes out of the oldest too.
 */

const DAY = 86_400_000;
const RUN_OUT_SLACK_DAYS = 0.5;
const GONE_AFTER_DAYS = 1;
/** extra counts as "too much" from this share of a week's use (and at least half a kg) */
export const TOO_MUCH_SHARE = 0.25;

export type PantryInput = {
  ingredientId: number;
  name: string;
  category: string;
  unit: string;
  /** average used per day (bought − binned), from the order prediction */
  dailyUse: number;
  ripeAfterDays: number;
  keepsDays: number;
  /** last couple of weeks, any order */
  deliveries: Array<{ at: Date; kg: number }>;
  waste: Array<{ at: Date; kg: number }>;
};

export type Batch = { arrived: Date; kg: number; ripeAt: Date; badAt: Date };

export type PantryLine = {
  ingredientId: number;
  name: string;
  category: string;
  unit: string;
  dailyUse: number;
  stock: number;
  batches: Batch[];
  /** days the stock lasts at the usual pace */
  daysLeft: number;
  /** the next delivery, guessed from the weekdays it usually comes */
  nextDelivery: Date | null;
  runningOut: boolean;
  /** what won't be used before it goes off */
  excess: number;
};

/** Plays the last weeks forward: boxes come in, use drains the oldest box at the usual pace, the bin takes from the oldest. */
export function shelfBatches(i: PantryInput, now: Date): Batch[] {
  type Ev = { at: number; kind: "in" | "bin"; kg: number };
  const events: Ev[] = [
    ...i.deliveries.filter((d) => d.at <= now).map((d) => ({ at: d.at.getTime(), kind: "in" as const, kg: d.kg })),
    ...i.waste.filter((w) => w.at <= now).map((w) => ({ at: w.at.getTime(), kind: "bin" as const, kg: w.kg })),
  ].sort((a, b) => a.at - b.at || (a.kind === "in" ? -1 : 1));
  const boxes: Array<{ arrived: number; kg: number }> = [];
  const take = (kg: number) => {
    while (kg > 1e-9 && boxes.length) {
      const b = boxes[0];
      const t = Math.min(b.kg, kg);
      b.kg -= t;
      kg -= t;
      if (b.kg <= 1e-9) boxes.shift();
    }
  };
  // a box that went off a day ago has been binned (or should have been): it leaves the shelf
  const goneAt = (arrived: number) => arrived + (i.ripeAfterDays + i.keepsDays + GONE_AFTER_DAYS) * DAY;
  let clock = events.length ? events[0].at : now.getTime();
  for (const e of [...events, { at: now.getTime(), kind: "bin" as const, kg: 0 }]) {
    take((i.dailyUse * (e.at - clock)) / DAY);
    clock = e.at;
    while (boxes.length && goneAt(boxes[0].arrived) <= clock) boxes.shift();
    if (e.kind === "in") boxes.push({ arrived: e.at, kg: e.kg });
    else take(e.kg);
  }
  return boxes.map((b) => {
    const ripeAt = b.arrived + i.ripeAfterDays * DAY;
    return { arrived: new Date(b.arrived), kg: Math.round(b.kg * 100) / 100, ripeAt: new Date(ripeAt), badAt: new Date(ripeAt + i.keepsDays * DAY) };
  });
}

/**
 * Next time the regular delivery comes: the same weekday and hour as one in the last week, a week on.
 * Small emergency top-ups (under half the biggest delivery) don't count: they're what running out looks like.
 */
export function nextDeliveryAfter(deliveries: Array<{ at: Date; kg: number }>, now: Date): Date | null {
  const recent = deliveries.filter((d) => d.at <= now && now.getTime() - d.at.getTime() < 7 * DAY);
  const biggest = Math.max(0, ...recent.map((d) => d.kg));
  const next = recent
    .filter((d) => d.kg >= biggest / 2)
    .map((d) => d.at.getTime() + 7 * DAY)
    .sort((a, b) => a - b)[0];
  return next === undefined ? null : new Date(next);
}

export function pantryLine(i: PantryInput, now: Date): PantryLine {
  const batches = shelfBatches(i, now);
  const stock = Math.round(batches.reduce((s, b) => s + b.kg, 0) * 100) / 100;
  const daysLeft = i.dailyUse > 0 ? stock / i.dailyUse : Infinity;
  const nextDelivery = nextDeliveryAfter(i.deliveries, now);
  const untilNext = nextDelivery ? (nextDelivery.getTime() - now.getTime()) / DAY : Infinity;
  // oldest first: each box gets used only once the boxes before it are gone, and only until it goes off
  let used = 0;
  let excess = 0;
  for (const b of batches) {
    const room = Math.max(0, (i.dailyUse * (b.badAt.getTime() - now.getTime())) / DAY - used);
    const t = Math.min(b.kg, room);
    used += t;
    excess += b.kg - t;
  }
  return {
    ingredientId: i.ingredientId,
    name: i.name,
    category: i.category,
    unit: i.unit,
    dailyUse: i.dailyUse,
    stock,
    batches,
    daysLeft,
    nextDelivery,
    // half a day of slack: running dry an hour before the van comes is normal, not a problem
    runningOut: i.dailyUse > 0 && daysLeft < untilNext - RUN_OUT_SLACK_DAYS,
    excess: Math.round(excess * 10) / 10,
  };
}

export type RipeSlot = "today" | "tomorrow" | "soon" | "later";
export type RipeCard = { ingredientId: number; name: string; category: string; unit: string; kg: number; arrived: Date; slot: RipeSlot; badAt: Date; ripeAt: Date };

/**
 * When each box will be ready, for food that ripens or goes off fast. Milk that keeps a week isn't on it.
 * today = ripe now, use it; tomorrow = ripe within a day; soon = in 2–3 days; later = after that.
 */
export const isTooMuch = (l: PantryLine) => l.excess >= Math.max(0.5, TOO_MUCH_SHARE * l.dailyUse * 7);

export function ripeSchedule(lines: Array<PantryLine & { ripeAfterDays: number }>, now: Date): RipeCard[] {
  const cards: RipeCard[] = [];
  for (const l of lines) {
    for (const b of l.batches) {
      if (b.kg < 0.05) continue;
      const toRipe = (b.ripeAt.getTime() - now.getTime()) / DAY;
      const toBad = (b.badAt.getTime() - now.getTime()) / DAY;
      if (l.ripeAfterDays <= 0 && toBad > 2) continue; // ready on arrival and not urgent
      const slot: RipeSlot = toRipe <= 0 ? "today" : toRipe <= 1 ? "tomorrow" : toRipe <= 3 ? "soon" : "later";
      cards.push({ ingredientId: l.ingredientId, name: l.name, category: l.category, unit: l.unit, kg: b.kg, arrived: b.arrived, slot, badAt: b.badAt, ripeAt: b.ripeAt });
    }
  }
  // soonest to go off first
  return cards.sort((a, b) => a.badAt.getTime() - b.badAt.getTime());
}

export type DayMoney = { day: Date; wasted: number; saveable: number; wastedKg: number; saveableKg: number };

/**
 * € thrown out per day of the week, and the part of it that was avoidable: products that were over-bought
 * (the prediction cuts them) and old boxes left to spoil (the prediction says rotate).
 */
export function moneyByDay(
  logs: Array<{ at: Date; cost: number; kg?: number; ingredientId: number | null; oldBatch?: boolean }>,
  weekStart: Date,
  fixable: Set<number>,
): DayMoney[] {
  const days: DayMoney[] = Array.from({ length: 7 }, (_, d) => ({ day: new Date(weekStart.getTime() + d * DAY), wasted: 0, saveable: 0, wastedKg: 0, saveableKg: 0 }));
  for (const l of logs) {
    const d = Math.floor((l.at.getTime() - weekStart.getTime()) / DAY);
    if (d < 0 || d > 6) continue;
    days[d].wasted += l.cost;
    days[d].wastedKg += l.kg ?? 0;
    if (l.oldBatch || (l.ingredientId !== null && fixable.has(l.ingredientId))) {
      days[d].saveable += l.cost;
      days[d].saveableKg += l.kg ?? 0;
    }
  }
  return days.map((x) => ({ ...x, wasted: Math.round(x.wasted * 100) / 100, saveable: Math.round(x.saveable * 100) / 100, wastedKg: Math.round(x.wastedKg * 10) / 10, saveableKg: Math.round(x.saveableKg * 10) / 10 }));
}
