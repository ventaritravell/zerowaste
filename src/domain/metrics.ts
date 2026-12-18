import type { IngredientWeek } from "./orders";

export function wasteRate(wasted: number, purchased: number): number | null {
  if (!(purchased > 0)) return null;
  return wasted / purchased;
}

export function weekTotals(rows: IngredientWeek[]) {
  const wastedKg = rows.reduce((s, r) => s + r.wastedKg, 0);
  const wastedCost = rows.reduce((s, r) => s + r.wastedCost, 0);
  const purchasedCost = rows.reduce((s, r) => s + r.purchasedCost, 0);
  const purchasedKg = rows.reduce((s, r) => s + r.purchasedKg, 0);
  return { wastedKg, wastedCost, purchasedCost, purchasedKg, rate: wasteRate(wastedCost, purchasedCost) };
}
