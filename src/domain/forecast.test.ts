import { describe, expect, it } from "vitest";
import { forecastLine, isOldBatchSpoil, orderMessage, ranOutDays, whatsappLink, type ForecastInput } from "./forecast";

const base = (weeks: ForecastInput["weeks"], over: Partial<ForecastInput> = {}): ForecastInput => ({
  ingredientId: 1,
  name: "Bananas",
  unit: "kg",
  supplierId: 1,
  packSizeKg: 1,
  weeks,
  ...over,
});
const w = (bought: number, wasted = 0, deliveries = 1) => ({ bought, wasted, deliveries });

describe("forecastLine", () => {
  it("orders less of what keeps going in the bin, and says why", () => {
    const l = forecastLine(base([w(15, 5), w(15, 4.5), w(15, 5), w(15, 4.5)], { packSizeKg: 3 }))!;
    expect(l.nextKg).toBe(12); // used ~10.3/week, rounded up to 3 kg boxes
    expect(l.usualKg).toBe(15);
    expect(l.change).toBeLessThan(0);
    expect(l.reasons.join(" ")).toMatch(/32% .*bin/);
  });

  it("orders more of what ran out mid-week and is being used more", () => {
    const l = forecastLine(
      base([w(16, 0.2, 2), w(18, 0.2, 2), w(24, 0.2, 2), w(18, 0.1, 1)], { name: "Milk", unit: "L", packSizeKg: 6 }),
    )!;
    expect(l.nextKg).toBe(24); // recent use ~21/week + 10% because it ran out → 24 L (4 packs of 6)
    expect(l.change).toBeGreaterThan(0);
    const why = l.reasons.join(" ");
    expect(why).toMatch(/re-ordered mid-week 3 times/);
    expect(why).toMatch(/more in the last 2 weeks/);
  });

  it("does not count a supplier that always delivers twice a week as running out", () => {
    const l = forecastLine(base([w(10, 0, 2), w(10, 0, 2), w(10, 0, 2), w(10, 0, 2)]))!;
    expect(l.nextKg).toBe(10);
    expect(l.reasons).toEqual(["Steady: matches what you used"]);
  });

  it("always explains a cut, even when waste is under the headline threshold", () => {
    const l = forecastLine(base([w(20, 2.8), w(20, 2.8), w(20, 2.8), w(20, 2.8)], { name: "Bread" }))!;
    expect(l.nextKg).toBe(18);
    expect(l.reasons).toEqual(["14% of what you bought went in the bin"]);
    const tiny = forecastLine(base([w(20, 1), w(20, 1), w(20, 1), w(20, 1)], { packSizeKg: 1 }))!;
    expect(tiny.nextKg).toBe(19);
    expect(tiny.reasons).toEqual(["Matches what you used lately"]);
  });

  it("skips anything not bought in the last month", () => {
    expect(forecastLine(base([w(0), w(0), w(0), w(0)]))).toBeNull();
  });

  it("never orders a negative amount when more was logged than bought", () => {
    const l = forecastLine(base([w(2, 3), w(2, 3), w(2, 3), w(2, 3)]))!;
    expect(l.nextKg).toBe(0);
  });
});

describe("an older batch left to spoil", () => {
  // Mon 7 Dec and Thu 10 Dec 2026, 08:00 Madrid
  const mon = new Date("2026-12-07T07:00:00Z");
  const thu = new Date("2026-12-10T07:00:00Z");

  it("is spoiled food thrown out soon after a newer batch came in a few days after the older one", () => {
    expect(isOldBatchSpoil(new Date("2026-12-11T20:00:00Z"), [mon, thu])).toBe(true);
  });

  it("is not food from a once-a-week delivery, which means too much was bought", () => {
    const lastMon = new Date("2026-11-30T07:00:00Z");
    expect(isOldBatchSpoil(new Date("2026-12-08T20:00:00Z"), [lastMon, mon])).toBe(false);
  });

  it("is not food thrown out before the newer batch arrived", () => {
    expect(isOldBatchSpoil(new Date("2026-12-09T20:00:00Z"), [mon, thu])).toBe(false);
  });

  it("keeps the order and says to rotate stock instead of cutting", () => {
    const weeks = [1, 2, 3, 4].map(() => ({ bought: 6, wasted: 3, deliveries: 2, oldBatchSpoiled: 2.4 }));
    const l = forecastLine(base(weeks, { name: "Avocado", packSizeKg: 3 }))!;
    expect(l.nextKg).toBe(6);
    expect(l.reasons[0]).toMatch(/older batch spoiled.*first in, first out/);
    // the same waste without the old-batch signal is a cut
    const cut = forecastLine(base(weeks.map((x) => ({ ...x, oldBatchSpoiled: 0 })), { packSizeKg: 3 }))!;
    expect(cut.nextKg).toBeLessThan(6);
  });
});

describe("the days it ran out", () => {
  const at = (iso: string, kg: number) => ({ at: new Date(iso), kg });
  it("is the day before each small top-up, not the weekly order", () => {
    const week = (d: number) => [
      at(`2026-12-${String(d).padStart(2, "0")}T07:00:00Z`, 12), // Mon order
      at(`2026-12-${String(d + 1).padStart(2, "0")}T08:00:00Z`, 3), // Tue top-up → ran out Mon
      at(`2026-12-${String(d + 4).padStart(2, "0")}T08:00:00Z`, 3), // Fri top-up → ran out Thu
    ];
    expect(ranOutDays([[at("2026-11-30T07:00:00Z", 12)], week(7), week(14)])).toEqual(["Mon", "Thu"]);
  });

  it("names them in the reason", () => {
    const l = forecastLine(base([w(12, 0, 1), w(18, 0, 3), w(18, 0, 3), w(18, 0, 3)], { unit: "L", packSizeKg: 6, ranOutDays: ["Mon", "Thu"] }))!;
    expect(l.reasons[0]).toBe("Ran out on Mon and Thu: you re-ordered mid-week 6 times");
  });

  it("does not show a usage trend that points against the order", () => {
    const l = forecastLine(base([w(15, 7), w(15, 7), w(15, 4.5), w(15, 4.5)], { packSizeKg: 3 }))!;
    expect(l.nextKg).toBeLessThan(15);
    expect(l.reasons.join(" ")).not.toMatch(/more in the last 2 weeks/);
  });
});

describe("sending the order", () => {
  const lines = [
    { name: "Milk", unit: "L", nextKg: 24, change: 0.2 },
    { name: "Bananas", unit: "kg", nextKg: 12, change: -0.2 },
  ];

  it("writes a short WhatsApp message a distributor can read at a glance", () => {
    const m = orderMessage("Huerta Fresca", "Verde Smoothie Bar", "Monday 21 December", lines);
    expect(m).toContain("Hola Huerta Fresca");
    expect(m).toContain("• Milk: 24 L");
    expect(m).toContain("• Bananas: 12 kg");
    expect(m).toContain("Monday 21 December");
  });

  it("links to the distributor's chat, or lets the kitchen pick one when no number is saved", () => {
    expect(whatsappLink("+34 600 12 34 56", "hi there")).toBe("https://wa.me/34600123456?text=hi%20there");
    expect(whatsappLink(null, "hi")).toBe("https://wa.me/?text=hi");
  });
});
