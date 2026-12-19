import { fmtQty } from "./forecast";

/**
 * Adjusting a supplier's order with the bin: every product where more than 10% of what was bought
 * went in the bin (last 4 weeks) is cut by that share, to the nearest half kilo or litre.
 */
export const ADJUST_ABOVE = 10; // percent, the same target the Today page uses

export type IncomingLine = { ingredientId: number; name: string; unit: "kg" | "L"; kg: number };
export type AdjustedLine = IncomingLine & { adjustedKg: number; binnedPct: number };

const half = (x: number) => Math.round(x * 2) / 2;

export function adjustOrder(lines: IncomingLine[], wasteRate: Record<number, number>): AdjustedLine[] {
  return lines.map((l) => {
    const binnedPct = Math.round((wasteRate[l.ingredientId] ?? 0) * 100);
    const adjustedKg = binnedPct > ADJUST_ABOVE ? Math.min(l.kg, Math.max(0.5, half(l.kg * (1 - binnedPct / 100)))) : l.kg;
    return { ...l, adjustedKg, binnedPct };
  });
}

/** The reply to the supplier: only what changes, so it's quick to read on a phone. */
export function adjustedMessage(supplierName: string, restaurantName: string, day: string, lines: Array<IncomingLine & { adjustedKg: number }>): string {
  const changed = lines.filter((l) => Math.abs(l.adjustedKg - l.kg) > 0.01);
  const rows = changed.map((l) => `• ${l.name}: ${fmtQty(l.kg, l.unit)} → ${fmtQty(l.adjustedKg, l.unit)}`);
  return `Hola ${supplierName}! A change to ${restaurantName}'s order for ${day}:\n\n${rows.join("\n")}\n\nEverything else stays the same. Thank you!`;
}
