/**
 * Next week's order from the last 4 weeks: what was bought (deliveries, including imported
 * WhatsApp / Makro orders) minus what the bin camera logged, so only what the kitchen really used.
 */

/** One 7-day window, oldest first: kg (or L) bought, kg logged in the bin, number of deliveries. */
export type WeekWindow = { bought: number; wasted: number; deliveries: number };

export type ForecastInput = {
  ingredientId: number;
  name: string;
  unit: string;
  supplierId: number;
  packSizeKg: number;
  /** 4 rolling 7-day windows ending now, oldest first */
  weeks: WeekWindow[];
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
  wastedKg: number;
  wasteRate: number;
  nextKg: number;
  /** nextKg vs usualKg: −0.2 = order 20% less */
  change: number;
  reasons: string[];
};

/** waste always worth pointing out */
const WASTE_NOTE = 0.15;
/** waste worth pointing out when it is why the order went down */
const WASTE_CUT_NOTE = 0.1;
const TREND_NOTE = 0.1;
/** extra buffer when the kitchen ran out mid-week at least twice */
const RAN_OUT_BUFFER = 0.1;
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

  const need = late * (extra >= 2 ? 1 + RAN_OUT_BUFFER : 1);
  const pack = i.packSizeKg > 0 ? i.packSizeKg : 1;
  const nextKg = round2(Math.max(0, Math.ceil(need / pack - EPS)) * pack);
  const usualKg = round2(bought / i.weeks.length);
  const wasteRate = wasted / bought;

  const reasons: string[] = [];
  if (wasteRate >= WASTE_NOTE || (nextKg < usualKg && wasteRate >= WASTE_CUT_NOTE)) reasons.push(`${pct(wasteRate)} of what you bought went in the bin`);
  if (extra >= 2) reasons.push(`You re-ordered mid-week ${extra} times: it ran out`);
  if (trend >= TREND_NOTE) reasons.push(`You used ${pct(trend)} more in the last 2 weeks`);
  if (trend <= -TREND_NOTE) reasons.push(`You used ${pct(trend)} less in the last 2 weeks`);
  if (!reasons.length) reasons.push(Math.abs(nextKg - usualKg) < EPS + 0.01 ? "Steady: matches what you used" : "Matches what you used lately");

  return {
    ingredientId: i.ingredientId,
    name: i.name,
    unit: i.unit,
    supplierId: i.supplierId,
    usualKg,
    usedKg: round2(mean(used)),
    wastedKg: round2(wasted),
    wasteRate,
    nextKg,
    change: usualKg > 0 ? nextKg / usualKg - 1 : 0,
    reasons,
  };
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
