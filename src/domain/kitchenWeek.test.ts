import { describe, expect, it } from "vitest";
import { KIDS_FOODS } from "./kidsFacts";
import { foodOf, handle, KITCHEN_FOODS, needed, newWeek, nextDay, orderAccuracy, stageOf, weekTotals, type KitchenWeek } from "./kitchenWeek";

const pileOf = (s: KitchenWeek, id: string) => s.piles.find((p) => p.foodId === id)!;
const days = (n: number) => {
  let s = newWeek();
  for (let i = 0; i < n; i++) s = nextDay(s);
  return s;
};

describe("kitchen week", () => {
  it("has six foods, each in the kids' facts", () => {
    expect(KITCHEN_FOODS.map((f) => f.id)).toEqual(["banana", "bread", "apple", "milk", "carrot", "tomato"]);
    const facts = new Set(KIDS_FOODS.map((f) => f.id));
    for (const f of KITCHEN_FOODS) expect(facts.has(f.id), f.id).toBe(true);
  });

  it("starts on Monday after lunch, with the order delivered and one day eaten", () => {
    const s = newWeek();
    expect(s.day).toBe(0);
    expect(pileOf(s, "banana")).toMatchObject({ units: 34, age: 0 });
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
    expect(p).toMatchObject({ age: 1, units: 28 });
    const t = handle(s, p.id, "cook");
    expect(t.piles.some((x) => x.id === p.id)).toBe(false);
    expect(t.outcomes.at(-1)).toMatchObject({ foodId: "banana", units: 28, stage: "old", result: "saved", eur: 7 });
  });

  it("composts only spoiled food; the bin always wastes", () => {
    const s = days(2);
    const p = pileOf(s, "banana");
    expect(p).toMatchObject({ age: 2, units: 28 });
    expect(handle(s, p.id, "compost").outcomes.at(-1)).toMatchObject({ stage: "spoiled", result: "good-compost" });
    expect(handle(s, p.id, "bin").outcomes.at(-1)).toMatchObject({ result: "wasted", eur: 7 });
    const apple = pileOf(s, "apple");
    expect(handle(s, apple.id, "compost").outcomes.at(-1)).toMatchObject({ stage: "fresh", result: "wasted" });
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
    expect(s.piles.some((x) => x.foodId === "banana")).toBe(false);
    expect(s.outcomes.find((o) => o.foodId === "banana")).toMatchObject({ station: "auto-bin", result: "wasted", units: 28 });
  });

  it("runs out of tomatoes on Thursday: they were under-ordered", () => {
    const s = days(3);
    expect(s.day).toBe(3);
    expect(s.eaten.tomato).toBe(20);
    expect(s.ranOut.tomato).toBe(4);
  });

  it("reaches Friday's order and stops there", () => {
    const s = days(4);
    expect(s.day).toBe(4);
    expect(nextDay(s)).toBe(s);
    expect(handle(s, 1, "bin")).toBe(s);
  });

  it("scores the order against the exact amount", () => {
    const exact = Object.fromEntries(KITCHEN_FOODS.map((f) => [f.id, needed(f)]));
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
    expect(t.savedEur).toBe(7);
    expect(t.wastedEur).toBe(30);
    expect(t.compostedEur).toBe(0);
  });
});
