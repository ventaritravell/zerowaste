import type { IngredientWeek } from "./orders";

export function wasteRate(wasted: number, purchased: number): number | null {
  if (!(purchased > 0)) return null;
  return wasted / purchased;
}

/**
 * Share of the week elapsed at `now` (min 1/7, max 1). Deliveries land on Monday but waste
 * accrues all week, so the current week's rate divides by purchases × this factor.
 */
export function paceFactor(start: Date, end: Date, now: Date): number {
  const f = (now.getTime() - start.getTime()) / (end.getTime() - start.getTime());
  return Math.min(1, Math.max(1 / 7, f));
}

export function weekTotals(rows: IngredientWeek[]) {
  const wastedKg = rows.reduce((s, r) => s + r.wastedKg, 0);
  const wastedCost = rows.reduce((s, r) => s + r.wastedCost, 0);
  const purchasedCost = rows.reduce((s, r) => s + r.purchasedCost, 0);
  const purchasedKg = rows.reduce((s, r) => s + r.purchasedKg, 0);
  return { wastedKg, wastedCost, purchasedCost, purchasedKg, rate: wasteRate(wastedCost, purchasedCost) };
}
