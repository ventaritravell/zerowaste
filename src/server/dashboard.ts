import type { Db } from "@/db/client";
import {
  getBaselineRate,
  getIngredientWeeks,
  getKgAvoided,
  getRecentLogs,
  getWeekSeries,
} from "@/db/queries";
import { shiftWeek } from "@/domain/week";
import { currentRestaurant, restaurantIngredients } from "./restaurant";

export async function getDashboardData(db: Db, now = new Date()) {
  const rest = await currentRestaurant(db);
  if (!rest) return null;
  const [series, baselineRate, kgAvoided, recent, perIngredient, catalog] = await Promise.all([
    getWeekSeries(db, rest.id, 3, now),
    getBaselineRate(db, rest.id),
    getKgAvoided(db, rest.id),
    getRecentLogs(db, rest.id, 12),
    getIngredientWeeks(db, rest.id, shiftWeek(now, 0)),
    restaurantIngredients(db, rest.id),
  ]);
  const current = series[series.length - 1];
  return {
    restaurant: rest,
    series,
    current,
    baselineRate,
    kgAvoided,
    recent: recent.map((r) => ({ ...r, loggedAt: r.loggedAt.toISOString(), thumbnail: r.thumbnail ?? null })),
    perIngredient: perIngredient.filter((r) => r.wastedCost > 0).sort((a, b) => b.wastedCost - a.wastedCost),
    catalog: catalog.map((c) => ({ id: c.id, name: c.name, pricePerKg: c.pricePerKg })),
  };
}

export type DashboardData = NonNullable<Awaited<ReturnType<typeof getDashboardData>>>;
