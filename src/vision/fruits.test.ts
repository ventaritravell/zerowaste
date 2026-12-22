import { describe, expect, it } from "vitest";
import { detectPrompt } from "./gemini";
import { FRUITS, fruitAges, fruitGuide, fruitPattern } from "./fruits";

describe("fruit guide", () => {
  it("tells a grapefruit from an avocado", () => {
    const g = fruitGuide();
    expect(g).toMatch(/grapefruit \(big round citrus/);
    expect(g).toMatch(/avocado \(pear-shaped/);
  });

  it("goes into the prompt, which names any food and never sees the stock list", () => {
    const p = detectPrompt();
    expect(p).toContain("grapefruit");
    expect(p).toMatch(/Name any food in the world/);
    expect(p).not.toMatch(/catalog|Avocado, Oranges/);
  });

  it("lists each fruit once, with a real weight", () => {
    const names = FRUITS.map((f) => f.name);
    expect(new Set(names).size).toBe(names.length);
    expect(FRUITS.length).toBeGreaterThanOrEqual(40);
    for (const f of FRUITS) expect(f.kg, f.name).toBeGreaterThan(0);
  });

  it("knows how every fruit looks very ripe and gone bad", () => {
    for (const f of FRUITS) {
      expect(f.ripe?.length ?? 0, f.name + " ripe").toBeGreaterThan(8);
      expect(f.bad?.length ?? 0, f.name + " bad").toBeGreaterThan(8);
    }
    const ages = fruitAges();
    expect(ages).toMatch(/banana: very ripe [^;]*; gone bad [^;]*black/);
    expect(ages).toMatch(/same name at every stage/);
  });

  it("puts the stages in the prompt: very ripe still counts as fine, gone bad is spoiled", () => {
    const p = detectPrompt();
    expect(p).toMatch(/banana: very ripe/);
    expect(p).toMatch(/very ripe is not spoiled/i);
  });

  it("matches names at a word start only", () => {
    const apple = FRUITS.find((f) => f.name === "apple")!;
    expect(fruitPattern(apple).test("pineapple")).toBe(false);
    expect(fruitPattern(apple).test("green apple")).toBe(true);
  });
});
