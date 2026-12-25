import { describe, expect, it } from "vitest";
import { KIDS_FOODS } from "./kidsFacts";
import {
  choicesNeeded,
  foodOf,
  handle,
  KITCHEN_FOODS,
  newWeek,
  nextDay,
  orderAccuracy,
  orderMonday,
  PAST_WEEKS,
  placeOrder,
  serveLunch,
  stageOf,
  suggestMonday,
  suggestOrder,
  weekAccuracy,
  weekTotals,
  type KitchenFoodId,
  type KitchenWeek,
} from "./kitchenWeek";

const pilesOf = (s: KitchenWeek, id: KitchenFoodId) => s.piles.filter((p) => p.foodId === id);
const pileOf = (s: KitchenWeek, id: KitchenFoodId) => pilesOf(s, id)[0];
/** The order the kitchen has always placed out of habit. */
const HABIT = Object.fromEntries(KITCHEN_FOODS.map((f) => [f.id, f.habit]));
const habitWeek = () => orderMonday(newWeek(), HABIT);
const SUGGESTED = { banana: 12, bread: 10, apple: 8, milk: 8, carrot: 10, tomato: 12 };

/** Plays to the given day's morning, serving lunch with the default (oldest first) and ordering `order` on Tuesday. */
function playTo(day: number, order: Partial<Record<KitchenFoodId, number>> = SUGGESTED) {
  let s = habitWeek();
  while (s.day < day) {
    s = serveLunch(s, {});
    if (s.day === 1) s = placeOrder(s, order);
    s = nextDay(s);
  }
  return s;
}

describe("kitchen week", () => {
  it("has six foods, each in the kids' facts", () => {
    expect(KITCHEN_FOODS.map((f) => f.id)).toEqual(["banana", "bread", "apple", "milk", "carrot", "tomato"]);
    const facts = new Set(KIDS_FOODS.map((f) => f.id));
    for (const f of KITCHEN_FOODS) expect(facts.has(f.id), f.id).toBe(true);
  });

  it("starts with an empty kitchen: no lunch until Monday's order is written", () => {
    const s = newWeek();
    expect(s).toMatchObject({ day: 0, served: false, piles: [], mondayOrder: null });
    expect(serveLunch(s, {})).toBe(s);
    expect(nextDay(s)).toBe(s);
    expect(newWeek()).toEqual(s);
  });

  it("delivers Monday's order before lunch, once", () => {
    const s = habitWeek();
    expect(pileOf(s, "banana")).toMatchObject({ units: 20, age: 0, batch: 0 });
    expect(s.delivered.banana).toBe(20);
    expect(s.mondaySuggested).toEqual(suggestMonday());
    expect(orderMonday(s, { banana: 99 })).toBe(s);
    expect(pilesOf(orderMonday(newWeek(), { ...HABIT, milk: 0 }), "milk")).toEqual([]);
  });

  it("past weeks wobble, but on average the children wanted exactly Kitchen Zero's Monday order", () => {
    expect(PAST_WEEKS).toHaveLength(4);
    const exact = suggestMonday();
    expect(exact).toEqual({ banana: 12, bread: 10, apple: 16, milk: 12, carrot: 20, tomato: 12 });
    for (const f of KITCHEN_FOODS) {
      const wanted = PAST_WEEKS.map((w) => w.find((x) => x.foodId === f.id)!.wanted);
      expect(wanted.reduce((a, b) => a + b, 0) / 4, f.id).toBe(exact[f.id]);
      expect(new Set(wanted).size, f.id).toBeGreaterThan(1);
    }
    const tomato = PAST_WEEKS[1].find((x) => x.foodId === "tomato")!;
    expect(tomato).toMatchObject({ ordered: 10, wanted: 13, eaten: 10, leftOver: 0, without: 3 });
  });

  it("an exact Monday order feeds everyone and leaves nothing by Tuesday night", () => {
    let s = orderMonday(newWeek(), suggestMonday());
    s = serveLunch(nextDay(serveLunch(s, {})), {});
    expect(weekTotals(s).withoutLunch).toBe(0);
    expect(s.piles).toEqual([]);
    expect(suggestOrder(s)).toEqual(suggestMonday());
  });

  it("scores both orders together", () => {
    let s = orderMonday(newWeek(), suggestMonday());
    expect(weekAccuracy(s)).toBe(100);
    s = serveLunch(nextDay(serveLunch(s, {})), {});
    s = placeOrder(s, { ...suggestOrder(s), banana: 24 });
    expect(weekAccuracy(s)).toBe(92);
    expect(weekAccuracy(habitWeek())).toBe(orderAccuracy(HABIT, suggestMonday()));
  });

  it("knows when each food turns", () => {
    expect([0, 1, 2].map((a) => stageOf(foodOf("banana"), a))).toEqual(["fresh", "old", "spoiled"]);
    expect([1, 2, 3].map((a) => stageOf(foodOf("apple"), a))).toEqual(["fresh", "old", "spoiled"]);
    expect([2, 3, 4].map((a) => stageOf(foodOf("carrot"), a))).toEqual(["fresh", "old", "spoiled"]);
  });

  it("serves each food's daily amount once", () => {
    const s = habitWeek();
    const t = serveLunch(s, {});
    expect(t.served).toBe(true);
    expect(pileOf(t, "banana").units).toBe(14);
    expect(t.eaten.banana).toBe(6);
    expect(serveLunch(t, {})).toBe(t);
  });

  it("cooking good food before lunch leaves the children short", () => {
    const s = habitWeek();
    const t = serveLunch(handle(s, pileOf(s, "banana").id, "cook"), {});
    expect(t.ranOut.banana).toBe(6);
  });

  it("runs out of tomatoes on Tuesday: the habit order was too small", () => {
    const s = serveLunch(nextDay(serveLunch(habitWeek(), {})), {});
    expect(s.ranOut.tomato).toBe(2);
    expect(pilesOf(s, "tomato")).toEqual([]);
  });

  it("cooks food that is getting old: saved", () => {
    const s = serveLunch(nextDay(serveLunch(habitWeek(), {})), {});
    const p = pileOf(s, "banana");
    expect(p).toMatchObject({ age: 1, units: 8 });
    const t = handle(s, p.id, "cook");
    expect(pilesOf(t, "banana")).toEqual([]);
    expect(t.outcomes.at(-1)).toMatchObject({ foodId: "banana", units: 8, stage: "old", result: "saved", eur: 2, day: 1 });
  });

  it("the day only ends after lunch, and Tuesday only after the order", () => {
    const mon = habitWeek();
    expect(nextDay(mon)).toBe(mon);
    const tue = serveLunch(nextDay(serveLunch(mon, {})), {});
    expect(nextDay(tue)).toBe(tue);
    expect(nextDay(placeOrder(tue, SUGGESTED)).day).toBe(2);
  });

  it("works out the exact Wednesday order from what is left on the counter", () => {
    const tue = serveLunch(nextDay(serveLunch(habitWeek(), {})), {});
    // bananas and bread spoil by Wednesday, so they don't count; apples, milk and carrots still do
    expect(suggestOrder(tue)).toEqual(SUGGESTED);
    const placed = placeOrder(tue, { ...SUGGESTED, banana: 20 });
    expect(placed.order).toMatchObject({ banana: 20, apple: 8 });
    expect(placed.suggested).toEqual(SUGGESTED);
  });

  it("delivers the children's order on Wednesday, next to Monday's batch", () => {
    const s = playTo(2);
    expect(pilesOf(s, "apple")).toMatchObject([
      { batch: 0, age: 2, units: 8 },
      { batch: 2, age: 0, units: 8 },
    ]);
    expect(pileOf(s, "banana")).toMatchObject({ batch: 0, age: 2 }); // spoiled, still on the counter
    expect(choicesNeeded(s)).toEqual(["apple", "milk", "carrot"]);
  });

  it("serving the old batch first: nobody goes without and nothing spoils", () => {
    let s = playTo(2);
    s = handle(s, pileOf(s, "banana").id, "compost");
    s = handle(s, pileOf(s, "bread").id, "compost");
    s = serveLunch(s, {}); // oldest first by default
    expect(s.batchPicks).toEqual({ good: 3, total: 3 });
    s = serveLunch(nextDay(s), {});
    const t = nextDay(s);
    expect(t.day).toBe(4);
    for (const f of KITCHEN_FOODS) expect(t.ranOut[f.id], f.id).toBe(f.id === "tomato" ? 2 : 0);
    expect(t.outcomes.filter((o) => o.result === "wasted")).toEqual([]);
  });

  it("serving the new batch first lets the old one spoil, and children go without", () => {
    let s = playTo(2);
    const fresh = pilesOf(s, "apple")[1];
    s = serveLunch(s, { apple: fresh.id });
    expect(s.batchPicks).toEqual({ good: 2, total: 3 });
    s = serveLunch(nextDay(s), {});
    expect(s.ranOut.apple).toBe(8);
    expect(s.outcomes.find((o) => o.foodId === "apple")).toBeUndefined();
    const fri = nextDay(s);
    expect(fri.outcomes.find((o) => o.foodId === "apple")).toMatchObject({ units: 8, result: "wasted" });
  });

  it("composts only spoiled food; the bin always wastes; spoiled food can't be cooked", () => {
    const s = playTo(2);
    const banana = pileOf(s, "banana");
    expect(handle(s, banana.id, "compost").outcomes.at(-1)).toMatchObject({ result: "good-compost" });
    expect(handle(s, banana.id, "bin").outcomes.at(-1)).toMatchObject({ result: "wasted", eur: 2 });
    expect(handle(s, banana.id, "cook").outcomes.at(-1)).toMatchObject({ result: "too-late", eur: 0 });
    expect(handle(s, banana.id, "cook").piles).toContainEqual(banana);
  });

  it("bins spoiled food left out overnight, and everything left after Thursday", () => {
    const fri = playTo(4);
    expect(fri.outcomes.find((o) => o.foodId === "banana")).toMatchObject({ station: "auto-bin", units: 8 });
    expect(fri.piles).toEqual([]);
    expect(nextDay(fri)).toBe(fri);
  });

  it("scores the order against Kitchen Zero's exact amount", () => {
    expect(orderAccuracy(SUGGESTED, SUGGESTED)).toBe(100);
    expect(orderAccuracy({ ...SUGGESTED, banana: 24 }, SUGGESTED)).toBe(83);
    expect(orderAccuracy({ ...SUGGESTED, carrot: 0 }, { ...SUGGESTED, carrot: 0 })).toBe(100);
  });

  it("adds up the week", () => {
    let s = serveLunch(nextDay(serveLunch(habitWeek(), {})), {});
    s = handle(s, pileOf(s, "banana").id, "cook");
    s = handle(s, pileOf(s, "bread").id, "bin");
    expect(weekTotals(s)).toEqual({ savedEur: 2, wastedEur: 6, compostedEur: 0, withoutLunch: 2 });
  });
});
