import { describe, expect, it } from "vitest";
import { adjustOrder, adjustedMessage } from "./adjust";

const line = (ingredientId: number, name: string, kg: number) => ({ ingredientId, name, unit: "kg" as const, kg });

describe("adjusting an order with what was binned", () => {
  it("cuts each product by the share binned, to the half kilo, only above 10%", () => {
    const out = adjustOrder(
      [line(1, "Bananas", 12), line(2, "Avocado", 6), line(3, "Strawberries", 5), line(4, "Spinach", 4), line(5, "Mango", 12), line(6, "Apples", 10)],
      { 1: 0.3, 2: 0.24, 3: 0.18, 4: 0.16, 5: 0.1004 },
    );
    expect(out.map((l) => l.adjustedKg)).toEqual([8.5, 4.5, 4, 3.5, 12, 10]);
    expect(out[0].binnedPct).toBe(30);
  });

  it("never orders nothing, and never more than they sent", () => {
    const [a, b] = adjustOrder([line(1, "Herbs", 0.5), line(2, "Kale", 1)], { 1: 0.9, 2: 0.6 });
    expect(a.adjustedKg).toBe(0.5);
    expect(b.adjustedKg).toBe(0.5);
  });

  it("tells the supplier only what changes", () => {
    const msg = adjustedMessage("Huerta Fresca", "Verde", "Sun 20 Dec", [
      { ...line(1, "Bananas", 12), adjustedKg: 8.5 },
      { ...line(6, "Apples", 10), adjustedKg: 10 },
    ]);
    expect(msg).toContain("Bananas: 12 kg → 8.5 kg");
    expect(msg).not.toContain("Apples");
  });
});
