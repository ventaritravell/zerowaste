import { describe, expect, it } from "vitest";
import { KIDS_FOODS } from "./kidsFacts";
import {
  END_DAY,
  exactOrder,
  handle,
  KITCHEN_FOODS,
  newWeek,
  nextDay,
  orderAccuracy,
  PAST_WEEKS,
  PEOPLE,
  placeOrder,
  rightStation,
  serveLunch,
  SURPRISES,
  weekNeed,
  weekTotals,
  type KitchenWeek,
  type Order,
  type Station,
} from "./kitchenWeek";

const HABIT: Order = Object.fromEntries(KITCHEN_FOODS.map((f) => [f.id, f.habit]));

/** Plays the whole week with `order`, sending each day's surprise to `decide(stage)` (or leaving it). */
function playWeek(order: Order, decide: ((stage: "old" | "spoiled") => Station) | null = rightStation) {
  let s: KitchenWeek = placeOrder(newWeek(), order);
  while (s.day < END_DAY) {
    s = serveLunch(s);
    if (s.surprise && decide) s = handle(s, decide(s.surprise.stage));
    s = nextDay(s);
  }
  return s;
}

describe("kitchen week", () => {
  it("has six foods, each in the kids' facts, for 100 students and 20 teachers", () => {
    expect(PEOPLE).toBe(120);
    const facts = new Set(KIDS_FOODS.map((f) => f.id));
    for (const f of KITCHEN_FOODS) expect(facts.has(f.id), f.id).toBe(true);
    expect(weekNeed("bread")).toBe(600); // everyone, 1 a day
    expect(weekNeed("milk")).toBe(500); // students only, 1 a day
  });

  it("past months: the habit order, and on average exactly the week's need was wanted", () => {
    expect(PAST_WEEKS).toHaveLength(3);
    for (const f of KITCHEN_FOODS) {
      const weeks = PAST_WEEKS.map((w) => w.find((x) => x.foodId === f.id)!);
      expect(weeks.reduce((n, w) => n + w.wanted, 0) / 3, f.id).toBe(weekNeed(f.id));
      for (const w of weeks) expect(w.eaten + w.binned).toBe(w.ordered);
    }
    const tomatoes = PAST_WEEKS[1].find((x) => x.foodId === "tomato")!;
    expect(tomatoes).toMatchObject({ ordered: 220, eaten: 220, binned: 0, ranOut: 30 });
    const bread = PAST_WEEKS[0].find((x) => x.foodId === "bread")!;
    expect(bread).toMatchObject({ ordered: 700, eaten: 610, binned: 90, ranOut: 0 });
  });

  it("nothing happens until the order is written; it can be written once", () => {
    const s = newWeek();
    expect(serveLunch(s)).toBe(s);
    expect(nextDay(s)).toBe(s);
    const t = placeOrder(s, { bread: 600, milk: -5 });
    expect(t.stock).toMatchObject({ bread: 600, milk: 0, apple: 0 });
    expect(placeOrder(t, HABIT)).toBe(t);
  });

  it("an exact order with smart choices: nobody goes without, nothing is left, only the mouldy leftovers are composted", () => {
    const s = playWeek(exactOrder());
    const t = weekTotals(s);
    expect(t.withoutLunch).toBe(0);
    expect(t.wastedEur).toBe(0);
    expect(t.leftOverEur).toBe(0);
    expect(t.rescues).toBe(SURPRISES.length);
    expect(t.savedEur).toBe(2.5 + 9 + 2); // banana bread, croutons, carrot soup
    expect(orderAccuracy(s.order!)).toBe(100);
  });

  it("serves lunch, then something spoils: getting-old food comes out of the delivery", () => {
    let s = placeOrder(newWeek(), exactOrder());
    s = serveLunch(s);
    expect(s.eaten.banana).toBe(24);
    expect(s.surprise).toMatchObject({ foodId: "banana", units: 10, stage: "old", fromStock: true });
    expect(s.stock.banana).toBe(120 - 24 - 10);
    expect(serveLunch(s)).toBe(s);
  });

  it("cooking getting-old food saves it and keeps it for lunch; mouldy food can't be cooked", () => {
    let s = serveLunch(placeOrder(newWeek(), exactOrder()));
    s = handle(s, "cook");
    expect(s.surprise).toBeNull();
    expect(s.stock.banana).toBe(96);
    expect(s.outcomes.at(-1)).toMatchObject({ result: "saved", eur: 2.5 });

    const w = playTo(2);
    expect(w.surprise).toMatchObject({ foodId: "tomato", stage: "spoiled", fromStock: false });
    const tooLate = handle(w, "cook");
    expect(tooLate.surprise).not.toBeNull();
    expect(tooLate.outcomes.at(-1)).toMatchObject({ result: "too-late", eur: 0 });
    expect(handle(w, "compost").outcomes.at(-1)).toMatchObject({ result: "good-compost" });
  });

  it("composting or binning good food wastes it, and children go without later", () => {
    const s = playWeek(exactOrder(), () => "bin");
    const t = weekTotals(s);
    expect(t.rescues).toBe(0);
    expect(s.ranOut.banana).toBe(10);
    expect(s.ranOut.bread).toBe(30);
    expect(s.ranOut.carrot).toBe(20);
    expect(t.withoutLunch).toBe(60);
    const composted = playWeek(exactOrder(), () => "compost");
    expect(weekTotals(composted).rescues).toBe(2); // only the two mouldy ones
  });

  it("spoiling food nobody deals with goes in the bin overnight", () => {
    const s = playWeek(exactOrder(), null);
    expect(s.outcomes.filter((o) => o.station === "auto-bin")).toHaveLength(SURPRISES.length);
    expect(weekTotals(s).rescues).toBe(0);
  });

  it("the habit order: tomatoes run out, the rest is left over and wasted on Friday", () => {
    const s = playWeek(HABIT);
    expect(s.ranOut.tomato).toBe(20);
    expect(s.ranOut.bread).toBe(0);
    const left = s.outcomes.filter((o) => o.station === "left-over");
    expect(left.find((o) => o.foodId === "bread")).toMatchObject({ units: 100, eur: 30 });
    expect(left.some((o) => o.foodId === "tomato")).toBe(false);
    expect(weekTotals(s).leftOverEur).toBe(30 + 24 + 18 + 10 + 6);
    expect(orderAccuracy(HABIT)).toBe(81);
  });

  it("if too little was ordered, getting-old food is only what's there", () => {
    const s = serveLunch(placeOrder(newWeek(), { ...exactOrder(), banana: 30 }));
    expect(s.surprise).toMatchObject({ foodId: "banana", units: 6 });
    const none = serveLunch(placeOrder(newWeek(), { ...exactOrder(), banana: 20 }));
    expect(none.surprise).toBeNull();
    expect(none.ranOut.banana).toBe(4);
  });
});

function playTo(day: number) {
  let s = placeOrder(newWeek(), exactOrder());
  for (;;) {
    s = serveLunch(s);
    if (s.day === day) return s;
    if (s.surprise) s = handle(s, rightStation(s.surprise.stage));
    s = nextDay(s);
  }
}
