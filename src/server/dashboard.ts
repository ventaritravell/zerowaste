import { isScrap } from "@/vision/match";
import type { Db } from "@/db/client";
import {
  getBaselineRate,
  getBinWeeks,
  getIngredientWeeks,
  getKgAvoided,
  getRecentLogs,
  getWeekSeries,
} from "@/db/queries";
import { atWeekTime, dayStart, shiftWeek } from "@/domain/week";
import { and, eq, gte, lte } from "drizzle-orm";
import { deliveries, wasteLogs } from "@/db/schema";
import { getForecast } from "@/db/queries";
import { isOldBatchSpoil } from "@/domain/forecast";
import { isTooMuch, moneyByDay, pantryLine, ripeSchedule } from "@/domain/pantry";

const DAY = 86_400_000;

/** The last 7 days (ending today, Madrid days), stock per box, what ripens when, and what's running out or piling up. */
async function getKitchenToday(db: Db, restaurantId: number, catalog: Awaited<ReturnType<typeof restaurantIngredients>>, now: Date) {
  const from = new Date(now.getTime() - 21 * DAY);
  const [forecast, dels, logs] = await Promise.all([
    getForecast(db, restaurantId, now),
    db
      .select({ id: deliveries.ingredientId, at: deliveries.deliveredAt, kg: deliveries.kg })
      .from(deliveries)
      .where(and(eq(deliveries.restaurantId, restaurantId), gte(deliveries.deliveredAt, from), lte(deliveries.deliveredAt, now))),
    db
      .select({ id: wasteLogs.ingredientId, label: wasteLogs.label, at: wasteLogs.loggedAt, kg: wasteLogs.kg, cost: wasteLogs.cost, spoiled: wasteLogs.spoiled })
      .from(wasteLogs)
      .where(and(eq(wasteLogs.restaurantId, restaurantId), gte(wasteLogs.loggedAt, from), lte(wasteLogs.loggedAt, now))),
  ]);
  const byId = new Map(forecast.map((f) => [f.ingredientId, f]));
  const delsOf = (id: number) => dels.filter((d) => d.id === id);

  const pantry = catalog.map((c) => {
    const f = byId.get(c.id);
    const line = pantryLine(
      {
        ingredientId: c.id,
        name: c.name,
        category: c.category,
        unit: c.unit,
        dailyUse: f ? f.paceKg / 7 : 0,
        ripeAfterDays: c.ripeAfterDays,
        keepsDays: c.keepsDays,
        deliveries: delsOf(c.id).map((d) => ({ at: d.at, kg: d.kg })),
        waste: logs.filter((l) => l.id === c.id).map((l) => ({ at: l.at, kg: l.kg })),
      },
      now,
    );
    return { ...line, ripeAfterDays: c.ripeAfterDays, rotate: f?.rotate ?? false };
  });

  // the last 7 Madrid days, today last
  const weekStart = shiftWeek(now, 0);
  const todayIdx = Math.floor((now.getTime() - weekStart.getTime()) / DAY);
  const start = atWeekTime(weekStart, todayIdx - 6, 0);
  const fixable = new Set(forecast.filter((f) => f.nextKg < f.usualKg - 1e-9).map((f) => f.ingredientId));
  const days = moneyByDay(
    // trim (peels, pits) is compost, not waste
    logs.filter((l) => !(l.id === null && isScrap(l.label))).map((l) => ({
      at: l.at,
      cost: l.cost,
      kg: l.kg,
      ingredientId: l.id,
      oldBatch: l.spoiled && l.id !== null && isOldBatchSpoil(l.at, delsOf(l.id).map((d) => d.at)),
    })),
    start,
    fixable,
  );

  const runningOut = pantry.filter((p) => p.runningOut).sort((a, b) => a.daysLeft - b.daysLeft);
  const tooMuch = pantry.filter(isTooMuch).sort((a, b) => b.excess - a.excess);
  // one list of what needs a person today, most urgent first
  const needs = [
    ...runningOut.map((p) => ({ kind: "out" as const, ingredientId: p.ingredientId, name: p.name, category: p.category, unit: p.unit, stock: p.stock, days: p.daysLeft, nextDelivery: p.nextDelivery })),
    ...pantry
      .filter((p) => p.rotate && p.batches.filter((b) => b.kg >= 0.05).length >= 2)
      .map((p) => ({ kind: "rotate" as const, ingredientId: p.ingredientId, name: p.name, category: p.category, unit: p.unit, stock: p.stock, oldest: p.batches[0].arrived })),
    ...tooMuch.map((p) => ({ kind: "much" as const, ingredientId: p.ingredientId, name: p.name, category: p.category, unit: p.unit, stock: p.stock, excess: p.excess })),
  ];
  // what's on the shelf and how long its oldest box stays good
  const shelf = pantry
    .filter((p) => p.stock >= 0.05 && p.batches.length)
    .map((p) => ({ ingredientId: p.ingredientId, name: p.name, category: p.category, unit: p.unit, stock: p.stock, offInDays: (p.batches[0].badAt.getTime() - now.getTime()) / DAY }))
    .sort((a, b) => a.offInDays - b.offInDays);

  return {
    days: days.map((d) => ({ ...d, day: d.day.toISOString() })),
    runningOut,
    tooMuch,
    needs,
    shelf,
    ripe: ripeSchedule(pantry, now),
    // which delivery box a throw comes out of: waste is taken from the oldest box first
    oldestBox: Object.fromEntries(
      pantry.filter((p) => p.batches.length).map((p) => [p.ingredientId, p.batches[0].arrived.toISOString()]),
    ) as Record<number, string>,
  };
}
import { currentRestaurant, restaurantIngredients } from "./restaurant";

export async function getDashboardData(db: Db, now = new Date()) {
  const rest = await currentRestaurant(db);
  if (!rest) return null;
  const [series, baselineRate, kgAvoided, recent, binToday, perIngredient, catalog, binWeeks] = await Promise.all([
    getWeekSeries(db, rest.id, 4, now),
    getBaselineRate(db, rest.id),
    getKgAvoided(db, rest.id),
    getRecentLogs(db, rest.id, 12),
    getRecentLogs(db, rest.id, 100, dayStart(now)),
    getIngredientWeeks(db, rest.id, shiftWeek(now, 0)),
    restaurantIngredients(db, rest.id),
    getBinWeeks(db, rest.id, now),
  ]);
  const current = series[series.length - 1];
  const today = await getKitchenToday(db, rest.id, catalog, now);
  return {
    restaurant: rest,
    series,
    current,
    baselineRate,
    kgAvoided,
    recent: recent.map((r) => ({ ...r, loggedAt: r.loggedAt.toISOString() })),
    binToday: binToday.map((r) => ({ ...r, loggedAt: r.loggedAt.toISOString() })),
    perIngredient: perIngredient.filter((r) => r.wastedCost > 0).sort((a, b) => b.wastedCost - a.wastedCost),
    catalog: catalog.map((c) => ({ id: c.id, name: c.name, pricePerKg: c.pricePerKg, unit: c.unit, category: c.category })),
    today,
    binWeeks,
  };
}

export type DashboardData = NonNullable<Awaited<ReturnType<typeof getDashboardData>>>;
