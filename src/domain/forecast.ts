/**
 * Next week's order from the last 4 weeks: what was bought (deliveries, including imported
 * WhatsApp / Metro orders) minus what the bin camera logged, so only what the kitchen really used.
 */

/** One 7-day window, oldest first: kg (or L) bought, kg logged in the bin, number of deliveries. */
export type WeekWindow = {
  bought: number;
  wasted: number;
  deliveries: number;
  /** spoiled waste from an older batch thrown out after a newer batch arrived (see oldBatchSpoiled) */
  oldBatchSpoiled?: number;
};

export type ForecastInput = {
  ingredientId: number;
  name: string;
  unit: string;
  supplierId: number;
  packSizeKg: number;
  /** 4 rolling 7-day windows ending now, oldest first */
  weeks: WeekWindow[];
  /** weekdays it ran out, the day before each mid-week top-up ("Mon", "Thu") */
  ranOutDays?: string[];
};

export type ForecastLine = {
  ingredientId: number;
  name: string;
  unit: string;
  supplierId: number;
  /** average bought per week over the month */
  usualKg: number;
  /** average used per week (bought − wasted) */
  usedKg: number;
  /** what the shop goes through per week now: last 2 weeks' use, +10% when it ran out (use is capped by what arrived) */
  paceKg: number;
  wastedKg: number;
  wasteRate: number;
  nextKg: number;
  /** nextKg vs usualKg: −0.2 = order 20% less */
  change: number;
  reasons: string[];
  /** an older batch was left to spoil: same amount, but use the oldest stock first */
  rotate: boolean;
};

/** waste always worth pointing out */
const WASTE_NOTE = 0.15;
/** waste worth pointing out when it is why the order went down */
const WASTE_CUT_NOTE = 0.1;
const TREND_NOTE = 0.1;
/** extra buffer when the kitchen ran out mid-week at least twice */
const RAN_OUT_BUFFER = 0.1;
/** share of the waste that must be an old batch left to spoil before the order is kept, not cut */
const OLD_BATCH_SHARE = 0.5;
const EPS = 1e-9;

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);
const round2 = (n: number) => Math.round(n * 100) / 100;
const pct = (n: number) => `${Math.round(Math.abs(n) * 100)}%`;

export function forecastLine(i: ForecastInput): ForecastLine | null {
  const bought = sum(i.weeks.map((w) => w.bought));
  if (bought <= 0) return null;
  const wasted = sum(i.weeks.map((w) => w.wasted));
  const used = i.weeks.map((w) => Math.max(0, w.bought - w.wasted));
  const half = Math.floor(used.length / 2);
  const early = mean(used.slice(0, half));
  const late = mean(used.slice(half));
  const trend = early > 0 ? late / early - 1 : 0;

  // Deliveries beyond the kitchen's usual rhythm are mid-week top-ups: it ran out.
  const counts = i.weeks.map((w) => w.deliveries).filter((n) => n > 0);
  const usual = counts.length ? Math.min(...counts) : 0;
  const extra = sum(counts.map((n) => n - usual));

  // Old box left to spoil while the new one was used: buying less won't help, rotating stock will.
  const oldBatch = sum(i.weeks.map((w) => w.oldBatchSpoiled ?? 0));
  const rotation = wasted > 0 && oldBatch / wasted >= OLD_BATCH_SHARE;
  const boughtLate = mean(i.weeks.slice(half).map((w) => w.bought));
  const pace = late * (extra >= 2 ? 1 + RAN_OUT_BUFFER : 1);
  const need = rotation ? Math.max(late, boughtLate) : pace;
  const pack = i.packSizeKg > 0 ? i.packSizeKg : 1;
  const nextKg = round2(Math.max(0, Math.ceil(need / pack - EPS)) * pack);
  const usualKg = round2(bought / i.weeks.length);
  const wasteRate = wasted / bought;

  const reasons: string[] = [];
  if (rotation) {
    reasons.push("The older batch spoiled after the new one arrived: finish the first box before opening the next (first in, first out)");
  } else if (wasteRate >= WASTE_NOTE || (nextKg < usualKg && wasteRate >= WASTE_CUT_NOTE)) {
    reasons.push(`${pct(wasteRate)} of what you bought went in the bin`);
  }
  if (extra >= 2) {
    const days = i.ranOutDays?.length ? `Ran out on ${i.ranOutDays.join(" and ")}: ` : "";
    reasons.push(days ? `${days}you re-ordered mid-week ${extra} times` : `You re-ordered mid-week ${extra} times: it ran out`);
  }
  // a trend only explains the order when it points the same way
  if (trend >= TREND_NOTE && nextKg >= usualKg) reasons.push(`You used ${pct(trend)} more in the last 2 weeks`);
  if (trend <= -TREND_NOTE && nextKg <= usualKg) reasons.push(`You used ${pct(trend)} less in the last 2 weeks`);
  if (!reasons.length) reasons.push(Math.abs(nextKg - usualKg) < EPS + 0.01 ? "Steady: matches what you used" : "Matches what you used lately");

  return {
    ingredientId: i.ingredientId,
    name: i.name,
    unit: i.unit,
    supplierId: i.supplierId,
    usualKg,
    usedKg: round2(mean(used)),
    paceKg: round2(pace),
    wastedKg: round2(wasted),
    wasteRate,
    nextKg,
    change: usualKg > 0 ? nextKg / usualKg - 1 : 0,
    reasons,
    rotate: rotation,
  };
}

const HOUR = 3_600_000;
/** batches this close together overlap: the older one should still be in use when the newer arrives */
const OVERLAP_GAP_MS = 4 * 24 * HOUR;
/** spoiled food thrown out this soon after the newer batch arrived came from the older one */
const AFTER_NEWER_MS = 4 * 24 * HOUR;

/**
 * True when spoiled food thrown out at `at` was the older batch, left while a newer one was used:
 * the newest delivery before it arrived within a few days of the previous one, and the throw came soon after.
 * Weekly-only deliveries (bananas every Monday) never match, so their waste still reads as "bought too much".
 */
export function isOldBatchSpoil(at: Date, deliveryTimes: Date[]): boolean {
  const before = deliveryTimes.map((d) => d.getTime()).filter((t) => t <= at.getTime()).sort((a, b) => a - b);
  if (before.length < 2) return false;
  const newer = before[before.length - 1];
  const older = before[before.length - 2];
  return newer - older <= OVERLAP_GAP_MS && at.getTime() - newer <= AFTER_NEWER_MS;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/**
 * The weekdays a product ran out: the day before each delivery beyond the usual number per week.
 * The extra ones are the smallest that week: an emergency top-up is a few cartons, the weekly order is the big one.
 */
export function ranOutDays(weeks: Array<Array<{ at: Date; kg: number }>>, timeZone = "Europe/Madrid"): string[] {
  const counts = weeks.map((w) => w.length).filter((n) => n > 0);
  if (!counts.length) return [];
  const usual = Math.min(...counts);
  const days = new Set<string>();
  for (const w of weeks) {
    const extras = [...w].sort((a, b) => b.kg - a.kg).slice(usual);
    for (const d of extras) days.add(new Date(d.at.getTime() - 24 * HOUR).toLocaleDateString("en-GB", { timeZone, weekday: "short" }));
  }
  return WEEKDAYS.filter((d) => days.has(d));
}

export const fmtQty = (n: number, unit: string) => `${Number.isInteger(n) ? n : n.toFixed(1)} ${unit}`;

/** The order as a short chat message for the distributor. */
export function orderMessage(
  supplierName: string,
  restaurantName: string,
  deliveryDay: string,
  lines: Array<{ name: string; unit: string; nextKg: number }>,
): string {
  const rows = lines.filter((l) => l.nextKg > 0).map((l) => `• ${l.name}: ${fmtQty(l.nextKg, l.unit)}`);
  return `Hola ${supplierName}! Order from ${restaurantName} for ${deliveryDay}:\n\n${rows.join("\n")}\n\nThank you!`;
}

/** wa.me link to the distributor's chat; with no saved number WhatsApp lets the kitchen pick the chat. */
export function whatsappLink(phone: string | null | undefined, text: string): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
