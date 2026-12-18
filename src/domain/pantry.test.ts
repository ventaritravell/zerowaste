import { describe, expect, it } from "vitest";
import { moneyByDay, nextDeliveryAfter, pantryLine, ripeSchedule, shelfBatches, type PantryInput } from "./pantry";

const D = (iso: string) => new Date(iso);
const avocado = (over: Partial<PantryInput> = {}): PantryInput => ({
  ingredientId: 8,
  name: "Avocado",
  category: "fruit",
  unit: "kg",
  dailyUse: 0.6,
  ripeAfterDays: 3,
  keepsDays: 2,
  deliveries: [
    { at: D("2026-12-14T07:00:00Z"), kg: 3 }, // Mon box
    { at: D("2026-12-17T07:00:00Z"), kg: 3 }, // Thu box
  ],
  waste: [],
  ...over,
});
const FRI = D("2026-12-18T09:00:00Z");

describe("what's on the shelf", () => {
  it("uses the oldest box first", () => {
    const b = shelfBatches(avocado(), FRI);
    // 4.08 days at 0.6/day = 2.45 kg used, all from Monday's box
    expect(b.map((x) => x.kg)).toEqual([0.55, 3]);
    expect(b[0].ripeAt).toEqual(D("2026-12-17T07:00:00Z"));
    expect(b[0].badAt).toEqual(D("2026-12-19T07:00:00Z"));
  });

  it("takes thrown-out food from the oldest box", () => {
    const b = shelfBatches(avocado({ waste: [{ at: D("2026-12-18T08:00:00Z"), kg: 0.5 }] }), FRI);
    expect(b.map((x) => x.kg)).toEqual([0.05, 3]);
  });

  it("never goes below empty", () => {
    expect(shelfBatches(avocado({ dailyUse: 5 }), FRI)).toEqual([]);
  });
});

describe("running out and too much", () => {
  it("is running out when the stock ends before the next delivery", () => {
    const oat: PantryInput = {
      ...avocado(),
      name: "Oat milk",
      unit: "L",
      dailyUse: 2.4,
      ripeAfterDays: 0,
      keepsDays: 10,
      deliveries: [{ at: D("2026-12-14T07:00:00Z"), kg: 12 }],
    };
    const l = pantryLine(oat, D("2026-12-17T20:00:00Z")); // Thu evening: 3.54 days × 2.4 used of 12
    expect(l.stock).toBeCloseTo(3.5, 1);
    expect(l.nextDelivery).toEqual(D("2026-12-21T07:00:00Z"));
    expect(l.runningOut).toBe(true);
  });

  it("counts what won't be used before it goes off as too much", () => {
    const bananas: PantryInput = {
      ...avocado(),
      name: "Bananas",
      dailyUse: 1.5,
      ripeAfterDays: 2,
      keepsDays: 3,
      deliveries: [{ at: D("2026-12-14T07:00:00Z"), kg: 15 }],
    };
    const l = pantryLine(bananas, FRI);
    // 15 − 4.08 × 1.5 ≈ 8.9 left, goes off Sat 07:00 (~0.9 days): ~1.3 can still be used
    expect(l.excess).toBeCloseTo(7.5, 1);
    expect(l.runningOut).toBe(false);
  });
});

describe("ripe on your schedule", () => {
  it("puts Monday's avocados on today and Thursday's on in 2–3 days", () => {
    const l = { ...pantryLine(avocado(), FRI), ripeAfterDays: 3 };
    const cards = ripeSchedule([l], FRI);
    expect(cards.map((c) => c.slot)).toEqual(["today", "soon"]);
  });

  it("leaves out food that keeps and doesn't need ripening", () => {
    const milk = { ...pantryLine(avocado({ name: "Whole milk", ripeAfterDays: 0, keepsDays: 7 }), FRI), ripeAfterDays: 0 };
    expect(ripeSchedule([milk], FRI)).toEqual([]);
  });
});

describe("money per day", () => {
  it("splits each day's waste into thrown away and could-be-saved", () => {
    const mon = D("2026-12-14T00:00:00+01:00");
    const days = moneyByDay(
      [
        { at: D("2026-12-14T18:00:00+01:00"), cost: 4, ingredientId: 1 }, // bananas: over-bought
        { at: D("2026-12-14T19:00:00+01:00"), cost: 1, ingredientId: 2 }, // strawberries: normal
        { at: D("2026-12-17T20:00:00+01:00"), cost: 3, ingredientId: 8, oldBatch: true }, // avocado: old box
      ],
      mon,
      new Set([1]),
    );
    expect(days[0]).toMatchObject({ wasted: 5, saveable: 4 });
    expect(days[3]).toMatchObject({ wasted: 3, saveable: 3 });
    expect(days[6]).toMatchObject({ wasted: 0, saveable: 0 });
  });
});

describe("next delivery", () => {
  it("is a week after each delivery from the last 7 days, soonest first", () => {
    expect(
      nextDeliveryAfter(
        [
          { at: D("2026-12-14T07:00:00Z"), kg: 3 },
          { at: D("2026-12-17T07:00:00Z"), kg: 3 },
        ],
        FRI,
      ),
    ).toEqual(D("2026-12-21T07:00:00Z"));
  });

  it("ignores small emergency top-ups", () => {
    const oat = [
      { at: D("2026-12-14T07:00:00Z"), kg: 12 },
      { at: D("2026-12-15T08:00:00Z"), kg: 3 }, // Tue top-up
    ];
    expect(nextDeliveryAfter(oat, D("2026-12-16T12:00:00Z"))).toEqual(D("2026-12-21T07:00:00Z"));
  });
});

describe("boxes that went off", () => {
  it("leave the shelf a day after they go off", () => {
    const old = avocado({ dailyUse: 0, deliveries: [{ at: D("2026-12-07T07:00:00Z"), kg: 3 }] });
    // ripe Thu 10, bad Sat 12, gone Sun 13
    expect(shelfBatches(old, D("2026-12-12T12:00:00Z"))).toHaveLength(1);
    expect(shelfBatches(old, D("2026-12-13T08:00:00Z"))).toEqual([]);
  });
});
