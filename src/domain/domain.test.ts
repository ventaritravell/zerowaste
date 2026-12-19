import { describe, expect, it } from "vitest";
import { dayStart, weekRange, weekStart } from "./week";
import { buildOrderLines, orderCsv, orderEmail, type IngredientWeek } from "./orders";
import { wasteRate, weekTotals } from "./metrics";
import { badgeState } from "./badge";
import { fmtAmount, fmtEur, fmtKg, fmtPct, parseAmount } from "./format";

const row = (p: Partial<IngredientWeek>): IngredientWeek => ({
  ingredientId: 1,
  name: "Tomatoes",
  supplierId: 1,
  purchasedKg: 10,
  wastedKg: 3,
  wastedCost: 7.2,
  purchasedCost: 24,
  packSizeKg: 2,
  ...p,
});

describe("week", () => {
  it("Sunday 23:30 Madrid belongs to the week that started the previous Monday", () => {
    expect(weekStart(new Date("2026-12-20T22:30:00Z")).toISOString()).toBe("2026-12-13T23:00:00.000Z");
  });
  it("Monday 00:10 Madrid starts a new week", () => {
    expect(weekStart(new Date("2026-12-20T23:10:00Z")).toISOString()).toBe("2026-12-20T23:00:00.000Z");
  });
  it("handles the March DST week", () => {
    expect(weekStart(new Date("2026-03-29T21:30:00Z")).toISOString()).toBe("2026-03-22T23:00:00.000Z");
    expect(weekRange(new Date("2026-03-25T12:00:00Z")).end.toISOString()).toBe("2026-03-29T22:00:00.000Z");
    expect(weekStart(new Date("2026-03-29T22:30:00Z")).toISOString()).toBe("2026-03-29T22:00:00.000Z");
  });
});

describe("metrics", () => {
  it("wasteRate is null when nothing was purchased", () => {
    expect(wasteRate(1, 0)).toBeNull();
    expect(wasteRate(1, 4)).toBe(0.25);
  });
  it("weekTotals sums € and kg", () => {
    const t = weekTotals([row({}), row({ wastedKg: 1, wastedCost: 2.8, purchasedCost: 16 })]);
    expect(t.wastedKg).toBe(4);
    expect(t.wastedCost).toBeCloseTo(10);
    expect(t.rate).toBeCloseTo(0.25);
    expect(weekTotals([]).rate).toBeNull();
  });
});

describe("orders", () => {
  it("cuts by waste rate and rounds up to pack size", () => {
    const [l] = buildOrderLines([row({})]);
    expect(l.nextKg).toBe(8);
    expect(l.savedKg).toBe(2);
    expect(l.wasteRate).toBeCloseTo(0.3);
  });
  it("does not over-round on floating point", () => {
    expect(buildOrderLines([row({ wastedKg: 2 })])[0].nextKg).toBe(8);
  });
  it("caps the cut at 50%", () => {
    const [l] = buildOrderLines([row({ wastedKg: 8 })]);
    expect(l.nextKg).toBe(6);
    expect(l.savedKg).toBe(4);
  });
  it("skips ingredients that were not purchased", () => {
    expect(buildOrderLines([row({ purchasedKg: 0, wastedKg: 1 })])).toEqual([]);
  });
  it("renders CSV and email", () => {
    const lines = buildOrderLines([row({})]);
    const csv = orderCsv(lines).trim().split("\n");
    expect(csv[0]).toBe("ingredient,last_week_kg,waste_rate,next_week_kg");
    expect(csv).toHaveLength(2);
    const mail = orderEmail("Huerta Fresca", "Verde Smoothie Bar", new Date("2026-12-20T23:00:00Z"), lines);
    expect(mail.subject).toContain("Verde Smoothie Bar");
    expect(mail.body).toContain("Tomatoes");
    expect(mail.body).toContain("8");
  });
});

describe("badge", () => {
  it("is never certified without purchases", () => {
    const b = badgeState({ rate: null, baselineRate: 0.18, target: 0.1, kgAvoided: 0 });
    expect(b.certified).toBe(false);
    expect(b.rateLabel).toBe("—");
  });
  it("certifies at or below target", () => {
    expect(badgeState({ rate: 0.08, baselineRate: 0.18, target: 0.1, kgAvoided: 3 }).certified).toBe(true);
  });
  it("tracks progress from baseline to target", () => {
    const b = badgeState({ rate: 0.14, baselineRate: 0.18, target: 0.1, kgAvoided: 0 });
    expect(b.progress).toBeCloseTo(0.5);
    expect(b.reductionPct).toBeCloseTo(22.22, 1);
    expect(b.certified).toBe(false);
  });
});

describe("format", () => {
  it("formats", () => {
    expect(fmtPct(null)).toBe("—");
    expect(fmtPct(0.123)).toBe("12.3%");
    expect(fmtKg(1.25)).toBe("1.3 kg");
    expect(fmtEur(3)).toMatch(/3[.,]00/);
  });
});

describe("amounts people can read", () => {
  it("shows grams under a kilo and litres for liquids", () => {
    expect(fmtAmount(0.36)).toBe("360 g");
    expect(fmtAmount(0.045)).toBe("45 g");
    expect(fmtAmount(0.002)).toBe("2 g");
    expect(fmtAmount(1.25)).toBe("1.3 kg");
    expect(fmtAmount(0.33, "L")).toBe("0.33 L");
    expect(fmtAmount(2, "L")).toBe("2.0 L");
    expect(fmtAmount(0)).toBe("0 g");
  });

  it("reads what a cook types into the weight box as kg", () => {
    expect(parseAmount("350 g")).toBeCloseTo(0.35);
    expect(parseAmount("350g")).toBeCloseTo(0.35);
    expect(parseAmount("0,4")).toBeCloseTo(0.4);
    expect(parseAmount("1.2 kg")).toBeCloseTo(1.2);
    expect(parseAmount("330 ml")).toBeCloseTo(0.33);
    expect(parseAmount("0.5 L")).toBeCloseTo(0.5);
    expect(parseAmount("lots")).toBeNaN();
    expect(parseAmount("")).toBeNaN();
  });
});

describe("dayStart", () => {
  it("is midnight in Madrid, in winter and in summer", () => {
    expect(dayStart(new Date("2026-12-19T17:30:00+01:00")).toISOString()).toBe("2026-12-18T23:00:00.000Z");
    expect(dayStart(new Date("2026-07-01T00:30:00+02:00")).toISOString()).toBe("2026-06-30T22:00:00.000Z");
  });
  it("just after midnight UTC is still the Madrid day that began an hour earlier", () => {
    expect(dayStart(new Date("2026-12-19T23:30:00Z")).toISOString()).toBe("2026-12-19T23:00:00.000Z");
  });
});
