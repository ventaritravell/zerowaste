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

/**
 * Rough climate cost of food thrown away: about 2.5 kg CO₂e for each kg of food, averaged over
 * what a café bins (fruit, veg, dairy). Shown with "≈" as an estimate, not a measurement.
 */
export const CO2E_PER_KG_FOOD = 2.5;
export const co2eOf = (kgFood: number) => kgFood * CO2E_PER_KG_FOOD;
