import { and, asc, desc, eq, gte, lt, sql } from "drizzle-orm";
import type { Db } from "./client";
import { deliveries, ingredients, orders, restaurants, wasteLogs } from "./schema";
import type { IngredientWeek } from "@/domain/orders";
import { wasteRate, weekTotals } from "@/domain/metrics";
import { shiftWeek, weekRange } from "@/domain/week";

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

/** Waste € not matched to an ingredient (unknown items) in the week — counted in totals. */
async function unmatchedCost(db: Db, restaurantId: number, start: Date, end: Date = weekRange(start).end) {
  const [r] = await db
    .select({ cost: sql<number>`coalesce(sum(${wasteLogs.cost}),0)`, kg: sql<number>`coalesce(sum(${wasteLogs.kg}),0)` })
    .from(wasteLogs)
    .where(
      and(
        eq(wasteLogs.restaurantId, restaurantId),
        sql`${wasteLogs.ingredientId} is null`,
        gte(wasteLogs.loggedAt, start),
        lt(wasteLogs.loggedAt, end),
      ),
    );
  return { cost: Number(r.cost), kg: Number(r.kg) };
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
      deliveredAt: deliveries.deliveredAt,
      source: deliveries.source,
      cost: sql<number>`${deliveries.kg} * ${ingredients.pricePerKg}`,
      upcoming: sql<boolean>`${deliveries.deliveredAt} > now()`,
    })
    .from(deliveries)
    .innerJoin(ingredients, eq(ingredients.id, deliveries.ingredientId))
    .where(eq(deliveries.restaurantId, restaurantId))
    .orderBy(desc(deliveries.deliveredAt), asc(ingredients.name))
    .limit(limit);
}

export async function getRecentLogs(db: Db, restaurantId: number, limit: number) {
  return db
    .select({
      id: wasteLogs.id,
      label: wasteLogs.label,
      kg: wasteLogs.kg,
      cost: wasteLogs.cost,
      confidence: wasteLogs.confidence,
      source: wasteLogs.source,
      corrected: wasteLogs.corrected,
      loggedAt: wasteLogs.loggedAt,
    })
    .from(wasteLogs)
    .where(eq(wasteLogs.restaurantId, restaurantId))
    .orderBy(desc(wasteLogs.loggedAt), desc(wasteLogs.id))
    .limit(limit);
}
