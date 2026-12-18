import { fmtKg, fmtPct } from "./format";

export type IngredientWeek = {
  ingredientId: number;
  name: string;
  supplierId: number;
  purchasedKg: number;
  wastedKg: number;
  wastedCost: number;
  purchasedCost: number;
  packSizeKg: number;
};

export type OrderLine = {
  ingredientId: number;
  name: string;
  lastWeekKg: number;
  wasteRate: number;
  nextKg: number;
  savedKg: number;
  /** "kg" or "L" */
  unit?: string;
  /** why the amount changed, from the monthly prediction */
  reasons?: string[];
};

export const MAX_CUT = 0.5;
const EPS = 1e-9;
const round2 = (n: number) => Math.round(n * 100) / 100;

export function buildOrderLines(rows: IngredientWeek[]): OrderLine[] {
  return rows
    .filter((r) => r.purchasedKg > 0)
    .map((r) => {
      const rate = Math.max(0, r.wastedKg / r.purchasedKg);
      const raw = r.purchasedKg * (1 - Math.min(rate, MAX_CUT));
      const pack = r.packSizeKg > 0 ? r.packSizeKg : 1;
      const nextKg = round2(Math.ceil(raw / pack - EPS) * pack);
      return {
        ingredientId: r.ingredientId,
        name: r.name,
        lastWeekKg: round2(r.purchasedKg),
        wasteRate: rate,
        nextKg,
        savedKg: round2(Math.max(0, r.purchasedKg - nextKg)),
      };
    });
}

export function orderCsv(lines: OrderLine[]): string {
  const head = "ingredient,last_week_kg,waste_rate,next_week_kg";
  const body = lines.map(
    (l) => `"${l.name.replace(/"/g, '""')}",${l.lastWeekKg},${l.wasteRate.toFixed(3)},${l.nextKg}`,
  );
  return [head, ...body].join("\n") + "\n";
}

export function orderEmail(
  supplierName: string,
  restaurantName: string,
  weekStart: Date,
  lines: OrderLine[],
): { subject: string; body: string } {
  const next = new Date(weekStart.getTime() + 7 * 86_400_000);
  const date = next.toLocaleDateString("en-GB", { timeZone: "Europe/Madrid", day: "numeric", month: "long" });
  const saved = lines.reduce((s, l) => s + l.savedKg, 0);
  const rows = lines
    .map((l) => `- ${l.name}: ${fmtKg(l.nextKg)} (last week ${fmtKg(l.lastWeekKg)}, ${fmtPct(l.wasteRate)} wasted)`)
    .join("\n");
  return {
    subject: `${restaurantName} — order for week of ${date}`,
    body:
      `Hello ${supplierName},\n\n` +
      `Please find our order for the week starting Monday ${date}:\n\n${rows}\n\n` +
      `We've adjusted quantities based on what our kitchen actually used last week ` +
      `(${fmtKg(saved)} less than last week in total).\n\n` +
      `Thank you,\n${restaurantName}`,
  };
}
