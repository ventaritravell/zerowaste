import { describe, expect, it } from "vitest";
import { COMPOST_YIELD, compostFrom, compostMessage } from "./compost";

describe("compostFrom", () => {
  it("counts fruit and greens, leaves milk and dairy out", () => {
    const c = compostFrom([
      { name: "Bananas", category: "fruit", kg: 4 },
      { name: "Spinach", category: "greens", kg: 1 },
      { name: "Oat milk", category: "milk", kg: 3 },
      { name: "Yogurt", category: "dairy", kg: 2 },
    ]);
    expect(c.scrapsKg).toBe(5);
    expect(c.compostKg).toBeCloseTo(5 * COMPOST_YIELD);
    expect(c.top.map((t) => t.name)).toEqual(["Bananas", "Spinach"]);
  });

  it("is empty when nothing compostable went in the bin", () => {
    const c = compostFrom([{ name: "Oat milk", category: "milk", kg: 3 }]);
    expect(c).toEqual({ scrapsKg: 0, compostKg: 0, top: [] });
  });

  it("keeps only the biggest scraps, largest first", () => {
    const c = compostFrom(
      ["a", "b", "c", "d"].map((name, i) => ({ name, category: "fruit", kg: i + 1 })),
      2,
    );
    expect(c.top).toEqual([
      { name: "d", kg: 4 },
      { name: "c", kg: 3 },
    ]);
  });
});

describe("compostMessage", () => {
  it("names the kitchen, the city and the kilos", () => {
    const m = compostMessage("Verde Smoothie Bar", "Valencia", 6.24);
    expect(m).toContain("Verde Smoothie Bar in Valencia");
    expect(m).toContain("6.2 kg");
  });
});
