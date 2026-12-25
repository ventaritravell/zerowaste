import { describe, expect, it } from "vitest";
import { KIDS_FOODS } from "./kidsFacts";
import { foodIcon } from "./foodIcon";

describe("kids' food facts", () => {
  it("has the twelve game foods, in order", () => {
    expect(KIDS_FOODS.map((f) => f.id)).toEqual([
      "pear", "carrot", "croissant", "bread", "banana", "apple", "milk", "rice", "potato", "tomato", "lettuce", "cheese",
    ]);
  });
  it("keeps every fact and tip short", () => {
    for (const f of KIDS_FOODS) {
      expect(f.fact.length, f.id).toBeGreaterThan(0);
      expect(f.tip.length, f.id).toBeGreaterThan(0);
      expect(f.fact.length, f.id).toBeLessThanOrEqual(160);
      expect(f.tip.length, f.id).toBeLessThanOrEqual(160);
    }
  });
  it("never gives a number without a source", () => {
    for (const f of KIDS_FOODS) {
      if (/\d/.test(f.fact)) expect(f.source, f.id).not.toBeNull();
      if (f.source) expect(f.source.url, f.id).toMatch(/^https:\/\//);
    }
  });
  it("rescues by cooking or freezing only", () => {
    for (const f of KIDS_FOODS) {
      expect(f.rescue.length, f.id).toBeGreaterThan(0);
      expect(f.rescue.every((a) => a === "cook" || a === "freeze"), f.id).toBe(true);
    }
  });
  it("draws a croissant as a croissant", () => {
    expect(foodIcon("Croissant")).toBe("🥐");
    expect(foodIcon("Croissants")).toBe("🥐");
  });
});
