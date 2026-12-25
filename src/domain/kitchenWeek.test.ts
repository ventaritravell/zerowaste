import { describe, expect, it } from "vitest";
import { KIDS_FOODS } from "./kidsFacts";
import { foodOf, handle, KITCHEN_FOODS, needed, newWeek, nextDay, orderAccuracy, stageOf, weekTotals, type KitchenWeek } from "./kitchenWeek";

const pileOf = (s: KitchenWeek, id: string) => s.piles.find((p) => p.foodId === id)!;
const days = (n: number, s = newWeek()) => {
  for (let i = 0; i < n; i++) s = nextDay(s);
  return s;
};
const exact = Object.fromEntries(KITCHEN_FOODS.map((f) => [f.id, needed(f)]));

describe("kitchen week", () => {
  it("has six foods, each in the kids' facts", () => {
    expect(KITCHEN_FOODS.map((f) => f.id)).toEqual(["banana", "bread", "apple", "milk", "carrot", "tomato"]);
    const facts = new Set(KIDS_FOODS.map((f) => f.id));
    for (const f of KITCHEN_FOODS) expect(facts.has(f.id), f.id).toBe(true);
  });

  it("starts on Monday after lunch, with half the order delivered and one day eaten", () => {
    const s = newWeek();
    expect(s.day).toBe(0);
    expect(pileOf(s, "banana")).toMatchObject({ units: 14, age: 0 });
    expect(s.eaten.banana).toBe(6);
    expect(s.delivered.banana).toBe(40);
    expect(newWeek()).toEqual(s);
  });

  it("knows when each food turns", () => {
    const banana = foodOf("banana");
    expect(stageOf(banana, 0)).toBe("fresh");
    expect(stageOf(banana, 1)).toBe("old");
    expect(stageOf(banana, 2)).toBe("spoiled");
    const apple = foodOf("apple");
    expect(stageOf(apple, 2)).toBe("fresh");
    expect(stageOf(apple, 4)).toBe("old");
    expect(stageOf(apple, 5)).toBe("spoiled");
  });

  it("cooks old food: saved", () => {
    const s = days(1);
    const p = pileOf(s, "banana");
    expect(p).toMatchObject({ age: 1, units: 8 });
    const t = handle(s, p.id, "cook");
    expect(t.piles.some((x) => x.id === p.id)).toBe(false);
    expect(t.outcomes.at(-1)).toMatchObject({ foodId: "banana", units: 8, stage: "old", result: "saved", eur: 2 });
  });

  it("delivers the second half on Wednesday, eaten after older food", () => {
    const s = days(2);
    const bananas = s.piles.filter((p) => p.foodId === "banana");
    expect(bananas).toMatchObject([
      { age: 2, units: 8 },
      { age: 0, units: 14 },
    ]);
    // Monday's apples were still good, so Wednesday's lunch finished them first
    expect(s.piles.filter((p) => p.foodId === "apple")).toMatchObject([{ age: 0, units: 12 }]);
  });

  it("composts only spoiled food; the bin always wastes", () => {
    const s = days(2);
    const p = pileOf(s, "banana");
    expect(p).toMatchObject({ age: 2, units: 8 });
    expect(handle(s, p.id, "compost").outcomes.at(-1)).toMatchObject({ stage: "spoiled", result: "good-compost" });
    expect(handle(s, p.id, "bin").outcomes.at(-1)).toMatchObject({ result: "wasted", eur: 2 });
    const apple = pileOf(s, "apple");
    expect(handle(s, apple.id, "compost").outcomes.at(-1)).toMatchObject({ stage: "fresh", station: "compost", result: "wasted" });
  });

  it("can't cook spoiled food, and leaves the pile there", () => {
    const s = days(2);
    const p = pileOf(s, "banana");
    const t = handle(s, p.id, "cook");
    expect(t.outcomes.at(-1)).toMatchObject({ result: "too-late", eur: 0 });
    expect(t.piles.some((x) => x.id === p.id)).toBe(true);
  });

  it("bins spoiled food left overnight", () => {
    const s = days(3);
    expect(s.outcomes.find((o) => o.foodId === "banana")).toMatchObject({ station: "auto-bin", result: "wasted", units: 8 });
  });

  it("runs out of tomatoes: they were under-ordered", () => {
    const s = days(3);
    expect(s.day).toBe(3);
    expect(s.eaten.tomato).toBe(20);
    expect(s.ranOut.tomato).toBe(4);
  });

  it("counts what is left after Thursday's lunch as waste", () => {
    const s = days(4);
    expect(s.day).toBe(4);
    expect(s.piles).toEqual([]);
    expect(s.outcomes.find((o) => o.foodId === "banana" && o.station === "left-over")).toMatchObject({ units: 8, result: "wasted", eur: 2 });
  });

  it("reaches Friday's order and stops there", () => {
    const s = days(4);
    expect(nextDay(s)).toBe(s);
    expect(handle(s, 1, "bin")).toBe(s);
  });

  it("the exact order lasts the week with nothing wasted and no one going without", () => {
    const s = days(4, newWeek(exact));
    expect(s.outcomes).toEqual([]);
    for (const f of KITCHEN_FOODS) {
      expect(s.ranOut[f.id], f.id).toBe(0);
      expect(s.eaten[f.id], f.id).toBe(needed(f));
    }
  });

  it("scores the order against the exact amount", () => {
    expect(needed(foodOf("banana"))).toBe(24);
    expect(orderAccuracy(exact)).toBe(100);
    const habit = Object.fromEntries(KITCHEN_FOODS.map((f) => [f.id, f.startOrder]));
    expect(orderAccuracy(habit)).toBeLessThan(80);
    expect(orderAccuracy({ ...exact, banana: 48 })).toBe(83);
  });

  it("adds up the week", () => {
    let s = days(1);
    s = handle(s, pileOf(s, "banana").id, "cook");
    s = handle(s, pileOf(s, "bread").id, "bin");
    const t = weekTotals(s);
    expect(t.savedEur).toBe(2);
    expect(t.wastedEur).toBe(7.5);
    expect(t.compostedEur).toBe(0);
  });
});
