import { and, asc, desc, eq, gte, lt, sql } from "drizzle-orm";
import type { Db } from "./client";
import { deliveries, ingredients, orders, restaurants, suppliers, wasteLogs } from "./schema";
import type { IngredientWeek } from "@/domain/orders";
import { forecastLine, isOldBatchSpoil, ranOutDays, type ForecastLine, type WeekWindow } from "@/domain/forecast";
import { wasteRate, weekTotals } from "@/domain/metrics";
import { shiftMonth, shiftWeek, weekRange } from "@/domain/week";
import { monthTotals, type MonthTotal } from "@/domain/monthStats";
import { binWeeks, type BinWeek } from "@/domain/binStats";
import { isScrap } from "@/vision/match";

export async function getRestaurant(db: Db, slug: string) {
  const [r] = await db.select().from(restaurants).where(eq(restaurants.slug, slug)).limit(1);
  return r ?? null;
}

/** Purchases and waste per ingredient for the week starting at `start`. */
export async function getIngredientWeeks(db: Db, restaurantId: number, start: Date): Promise<IngredientWeek[]> {
  return getIngredientWindow(db, restaurantId, start, weekRange(start).end);
}

/** Purchases and waste per ingredient in [start, end). */
export async function getIngredientWindow(db: Db, restaurantId: number, start: Date, end: Date): Promise<IngredientWeek[]> {
  const ings = await db.select().from(ingredients).where(eq(ingredients.restaurantId, restaurantId)).orderBy(asc(ingredients.name));
  const bought = await db
    .select({ id: deliveries.ingredientId, kg: sql<number>`sum(${deliveries.kg})` })
    .from(deliveries)
    .where(and(eq(deliveries.restaurantId, restaurantId), gte(deliveries.deliveredAt, start), lt(deliveries.deliveredAt, end)))
    .groupBy(deliveries.ingredientId);
  const wasted = await db
    .select({ id: wasteLogs.ingredientId, kg: sql<number>`sum(${wasteLogs.kg})`, cost: sql<number>`sum(${wasteLogs.cost})` })
    .from(wasteLogs)
    .where(and(eq(wasteLogs.restaurantId, restaurantId), gte(wasteLogs.loggedAt, start), lt(wasteLogs.loggedAt, end)))
    .groupBy(wasteLogs.ingredientId);
  const b = new Map(bought.map((r) => [r.id, Number(r.kg)]));
  const w = new Map(wasted.map((r) => [r.id, { kg: Number(r.kg), cost: Number(r.cost) }]));
  return ings.map((i) => {
    const purchasedKg = b.get(i.id) ?? 0;
    return {
      ingredientId: i.id,
      name: i.name,
      supplierId: i.supplierId,
      purchasedKg,
      wastedKg: w.get(i.id)?.kg ?? 0,
      wastedCost: w.get(i.id)?.cost ?? 0,
      purchasedCost: purchasedKg * i.pricePerKg,
      packSizeKg: i.packSizeKg,
    };
  });
}

/**
 * Waste not matched to an ingredient (unknown items) in the week — counted in totals.
 * Trim (peels, pits, cores) is left out: it's thrown even with a perfect order, so it isn't waste.
 */
async function unmatchedCost(db: Db, restaurantId: number, start: Date, end: Date = weekRange(start).end) {
  const rows = await db
    .select({ label: wasteLogs.label, cost: wasteLogs.cost, kg: wasteLogs.kg })
    .from(wasteLogs)
    .where(
      and(
        eq(wasteLogs.restaurantId, restaurantId),
        sql`${wasteLogs.ingredientId} is null`,
        gte(wasteLogs.loggedAt, start),
        lt(wasteLogs.loggedAt, end),
      ),
    );
  const waste = rows.filter((r) => !isScrap(r.label));
  return { cost: waste.reduce((n, r) => n + r.cost, 0), kg: waste.reduce((n, r) => n + r.kg, 0) };
}

export type WeekSummary = {
  weekStart: Date;
  wastedCost: number;
  wastedKg: number;
  purchasedCost: number;
  /** € waste rate; for the current week, the rolling last 7 days (see rollingRate) */
  rate: number | null;
  isCurrent: boolean;
};

export async function getWeekSummary(db: Db, restaurantId: number, start: Date, now: Date): Promise<WeekSummary> {
  const rows = await getIngredientWeeks(db, restaurantId, start);
  const extra = await unmatchedCost(db, restaurantId, start);
  const t = weekTotals(rows);
  const { end } = weekRange(start);
  const isCurrent = now >= start && now < end;
  const wastedCost = t.wastedCost + extra.cost;
  return {
    weekStart: start,
    wastedCost,
    wastedKg: t.wastedKg + extra.kg,
    purchasedCost: t.purchasedCost,
    rate: isCurrent ? await rollingRate(db, restaurantId, now) : wasteRate(wastedCost, t.purchasedCost),
    isCurrent,
  };
}

/**
 * € wasted ÷ € bought over the last 7 days. Used for the current week: deliveries land on
 * Monday but waste builds all week, so a calendar-week rate would look perfect every Monday.
 * A rolling window always holds one weekly delivery and a full week of bin logs.
 */
export async function rollingRate(db: Db, restaurantId: number, now: Date): Promise<number | null> {
  const from = new Date(now.getTime() - 7 * 86_400_000);
  const t = weekTotals(await getIngredientWindow(db, restaurantId, from, now));
  const extra = await unmatchedCost(db, restaurantId, from, now);
  return wasteRate(t.wastedCost + extra.cost, t.purchasedCost);
}

/** Last `weeks` weeks ending with the current one, oldest first. */
export async function getWeekSeries(db: Db, restaurantId: number, weeks: number, now: Date) {
  const out: WeekSummary[] = [];
  for (let k = weeks - 1; k >= 0; k--) out.push(await getWeekSummary(db, restaurantId, shiftWeek(now, -k), now));
  return out;
}

/** Rate of the restaurant's first week with deliveries. */
export async function getBaselineRate(db: Db, restaurantId: number): Promise<number | null> {
  const [first] = await db
    .select({ at: deliveries.deliveredAt })
    .from(deliveries)
    .where(eq(deliveries.restaurantId, restaurantId))
    .orderBy(asc(deliveries.deliveredAt))
    .limit(1);
  if (!first) return null;
  const start = shiftWeek(first.at, 0);
  return (await getWeekSummary(db, restaurantId, start, new Date(0))).rate;
}

export async function getKgAvoided(db: Db, restaurantId: number): Promise<number> {
  const accepted = await db
    .select({ lines: orders.lines })
    .from(orders)
    .where(and(eq(orders.restaurantId, restaurantId), eq(orders.status, "accepted")));
  return accepted.reduce((s, o) => s + o.lines.reduce((t, l) => t + l.savedKg, 0), 0);
}

export async function getRecentDeliveries(db: Db, restaurantId: number, limit: number) {
  return db
    .select({
      id: deliveries.id,
      name: ingredients.name,
      kg: deliveries.kg,
      unit: ingredients.unit,
      deliveredAt: deliveries.deliveredAt,
      source: deliveries.source,
      cost: sql<number>`${deliveries.kg} * ${ingredients.pricePerKg}`,
      upcoming: sql<boolean>`${deliveries.deliveredAt} > now()`,
      // deliveries don't store a supplier: each product belongs to one
      supplierId: suppliers.id,
      supplier: suppliers.name,
      supplierPhone: suppliers.phone,
    })
    .from(deliveries)
    .innerJoin(ingredients, eq(ingredients.id, deliveries.ingredientId))
    .innerJoin(suppliers, eq(suppliers.id, ingredients.supplierId))
    .where(eq(deliveries.restaurantId, restaurantId))
    .orderBy(desc(deliveries.deliveredAt), asc(ingredients.name))
    .limit(limit);
}

/** Newest throws first; with `since`, only those logged at or after that moment (e.g. the start of today). */
export async function getRecentLogs(db: Db, restaurantId: number, limit: number, since?: Date) {
  return db
    .select({
      id: wasteLogs.id,
      label: wasteLogs.label,
      kg: wasteLogs.kg,
      unit: sql<string>`coalesce(${ingredients.unit}, 'kg')`,
      cost: wasteLogs.cost,
      confidence: wasteLogs.confidence,
      source: wasteLogs.source,
      corrected: wasteLogs.corrected,
      loggedAt: wasteLogs.loggedAt,
    })
    .from(wasteLogs)
    .leftJoin(ingredients, eq(ingredients.id, wasteLogs.ingredientId))
    .where(since ? and(eq(wasteLogs.restaurantId, restaurantId), gte(wasteLogs.loggedAt, since)) : eq(wasteLogs.restaurantId, restaurantId))
    .orderBy(desc(wasteLogs.loggedAt), desc(wasteLogs.id))
    .limit(limit);
}

const DAY = 86_400_000;
export const FORECAST_WEEKS = 4;

/** Next week's predicted order per ingredient, from the last 4 rolling weeks of deliveries and bin logs. */
export async function getForecast(db: Db, restaurantId: number, now: Date): Promise<ForecastLine[]> {
  const from = new Date(now.getTime() - FORECAST_WEEKS * 7 * DAY);
  const ings = await db.select().from(ingredients).where(eq(ingredients.restaurantId, restaurantId)).orderBy(asc(ingredients.name));
  const bought = await db
    .select({ id: deliveries.ingredientId, kg: deliveries.kg, at: deliveries.deliveredAt })
    .from(deliveries)
    .where(and(eq(deliveries.restaurantId, restaurantId), gte(deliveries.deliveredAt, from), lt(deliveries.deliveredAt, now)));
  const wasted = await db
    .select({ id: wasteLogs.ingredientId, kg: wasteLogs.kg, at: wasteLogs.loggedAt, spoiled: wasteLogs.spoiled })
    .from(wasteLogs)
    .where(and(eq(wasteLogs.restaurantId, restaurantId), gte(wasteLogs.loggedAt, from), lt(wasteLogs.loggedAt, now)));

  const windows = new Map<number, WeekWindow[]>(
    ings.map((i) => [i.id, Array.from({ length: FORECAST_WEEKS }, () => ({ bought: 0, wasted: 0, deliveries: 0 }))]),
  );
  // a week further back, so the first throws in the window can see the batch before theirs
  const earlierDeliveries = await db
    .select({ id: deliveries.ingredientId, at: deliveries.deliveredAt })
    .from(deliveries)
    .where(and(eq(deliveries.restaurantId, restaurantId), gte(deliveries.deliveredAt, new Date(from.getTime() - 7 * DAY)), lt(deliveries.deliveredAt, now)));
  const deliveryTimes = new Map<number, Date[]>();
  for (const d of earlierDeliveries) deliveryTimes.set(d.id, [...(deliveryTimes.get(d.id) ?? []), d.at]);
  const windowTimes = new Map<number, Array<Array<{ at: Date; kg: number }>>>(
    ings.map((i) => [i.id, Array.from({ length: FORECAST_WEEKS }, () => [] as Array<{ at: Date; kg: number }>)]),
  );
  const slot = (at: Date) => Math.min(FORECAST_WEEKS - 1, Math.floor((at.getTime() - from.getTime()) / (7 * DAY)));
  for (const b of bought) {
    const w = windows.get(b.id)?.[slot(b.at)];
    if (w) {
      w.bought += b.kg;
      w.deliveries += 1;
      windowTimes.get(b.id)![slot(b.at)].push({ at: b.at, kg: b.kg });
    }
  }
  for (const x of wasted) {
    const w = x.id === null ? undefined : windows.get(x.id)?.[slot(x.at)];
    if (!w) continue;
    w.wasted += x.kg;
    if (x.spoiled && isOldBatchSpoil(x.at, deliveryTimes.get(x.id!) ?? [])) w.oldBatchSpoiled = (w.oldBatchSpoiled ?? 0) + x.kg;
  }
  return ings.flatMap((i) => {
    const line = forecastLine({
      ingredientId: i.id,
      name: i.name,
      unit: i.unit,
      supplierId: i.supplierId,
      packSizeKg: i.packSizeKg,
      weeks: windows.get(i.id)!,
      ranOutDays: ranOutDays(windowTimes.get(i.id)!),
    });
    return line ? [line] : [];
  });
}

export type PastOrder = {
  supplier: string;
  deliveredAt: string;
  source: "seed" | "manual" | "order" | "import";
  lines: Array<{ name: string; kg: number; unit: string }>;
};

/** The last 4 weeks of deliveries, one entry per supplier delivery, newest first. */
export async function getPastOrders(db: Db, restaurantId: number, now: Date): Promise<PastOrder[]> {
  const from = new Date(now.getTime() - FORECAST_WEEKS * 7 * DAY);
  const rows = await db
    .select({
      supplier: suppliers.name,
      at: deliveries.deliveredAt,
      source: deliveries.source,
      name: ingredients.name,
      kg: deliveries.kg,
      unit: ingredients.unit,
    })
    .from(deliveries)
    .innerJoin(ingredients, eq(ingredients.id, deliveries.ingredientId))
    .innerJoin(suppliers, eq(suppliers.id, ingredients.supplierId))
    .where(and(eq(deliveries.restaurantId, restaurantId), gte(deliveries.deliveredAt, from), lt(deliveries.deliveredAt, now)))
    .orderBy(desc(deliveries.deliveredAt), asc(suppliers.name), asc(ingredients.name));
  const out: PastOrder[] = [];
  for (const r of rows) {
    const at = r.at.toISOString();
    const last = out[out.length - 1];
    if (last && last.deliveredAt === at && last.supplier === r.supplier && last.source === r.source) {
      last.lines.push({ name: r.name, kg: r.kg, unit: r.unit });
    } else {
      out.push({ supplier: r.supplier, deliveredAt: at, source: r.source, lines: [{ name: r.name, kg: r.kg, unit: r.unit }] });
    }
  }
  return out;
}

/** The last `weeks` rolling 7-day windows of bin logs and deliveries, newest first (see domain/binStats). */
export async function getBinWeeks(db: Db, restaurantId: number, now: Date, weeks = 4): Promise<BinWeek[]> {
  const since = new Date(now.getTime() - weeks * 7 * DAY);
  const [logs, dels] = await Promise.all([
    db
      .select({
        at: wasteLogs.loggedAt,
        kg: wasteLogs.kg,
        label: wasteLogs.label,
        category: sql<string>`coalesce(${ingredients.category}, 'other')`,
        ingredientId: wasteLogs.ingredientId,
        source: wasteLogs.source,
        corrected: wasteLogs.corrected,
      })
      .from(wasteLogs)
      .leftJoin(ingredients, eq(ingredients.id, wasteLogs.ingredientId))
      .where(and(eq(wasteLogs.restaurantId, restaurantId), gte(wasteLogs.loggedAt, since))),
    db
      .select({ at: deliveries.deliveredAt, kg: deliveries.kg })
      .from(deliveries)
      .where(and(eq(deliveries.restaurantId, restaurantId), gte(deliveries.deliveredAt, since))),
  ]);
  return binWeeks(
    logs.map((l) => ({ ...l, at: new Date(l.at), hasIngredient: l.ingredientId !== null })),
    dels.map((d) => ({ at: new Date(d.at), kg: d.kg })),
    now,
    weeks,
  );
}

/** Food thrown away per calendar month (trim left out), the last `months` months, oldest first. */
export async function getMonthSeries(db: Db, restaurantId: number, months: number, now: Date): Promise<MonthTotal[]> {
  const since = shiftMonth(now, -(months - 1));
  const logs = await db
    .select({ at: wasteLogs.loggedAt, kg: wasteLogs.kg, label: wasteLogs.label })
    .from(wasteLogs)
    .where(and(eq(wasteLogs.restaurantId, restaurantId), gte(wasteLogs.loggedAt, since)));
  return monthTotals(logs.map((l) => ({ ...l, at: new Date(l.at) })), now, months);
}

/** When the kitchen logged its first throw, or null if it never has. */
export async function getFirstLogAt(db: Db, restaurantId: number): Promise<Date | null> {
  const [first] = await db
    .select({ at: wasteLogs.loggedAt })
    .from(wasteLogs)
    .where(eq(wasteLogs.restaurantId, restaurantId))
    .orderBy(asc(wasteLogs.loggedAt))
    .limit(1);
  return first ? new Date(first.at) : null;
}
