const eur = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", minimumFractionDigits: 2 });

export const fmtEur = (n: number) => eur.format(Number.isFinite(n) ? n : 0);
export const fmtPct = (n: number | null) => (n === null || !Number.isFinite(n) ? "—" : `${(n * 100).toFixed(1)}%`);

/** 0.36 → "360 g", 1.25 → "1.3 kg"; liquids: 0.33 → "0.33 L". A bin throw is often under a kilo. */
export function fmtAmount(n: number, unit = "kg") {
  const v = Number.isFinite(n) ? Math.max(0, n) : 0;
  if (unit === "L") return v < 1 && v > 0 ? `${v.toFixed(2)} L` : `${v.toFixed(1)} L`;
  if (unit === "kg" && v < 1) return `${Math.round(v * 1000)} g`;
  return `${v.toFixed(1)} ${unit}`;
}

export const fmtKg = (n: number) => fmtAmount(n, "kg");

/** What a cook types in the weight box, as kg (or L): "350 g", "0,4", "1.2 kg", "330 ml". NaN if unreadable. */
export function parseAmount(text: string): number {
  const m = text.trim().toLowerCase().replace(",", ".").match(/^(\d+(?:\.\d+)?|\.\d+)\s*(g|gr|grams?|kg|kilos?|ml|l|litres?|liters?)?$/);
  if (!m) return NaN;
  const n = Number(m[1]);
  return m[2] && /^(g|gr|gram|grams|ml)$/.test(m[2]) ? n / 1000 : n;
}
