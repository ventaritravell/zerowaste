import { describe, expect, it } from "vitest";
import { act, BIN_MS, MAX_ON_SCREEN, newGame, ROUND_MS, stageOf, tick, type GameState } from "./rescueGame";
import type { GameAction } from "./kidsFacts";

/** A game with exactly one item of `foodId`, aged `age` ms. */
function oneItem(foodId: string, age: number): GameState {
  return { ...newGame(1), items: [{ key: 99, foodId, age }] };
}
const play = (foodId: string, age: number, action: GameAction) => {
  const s = act(oneItem(foodId, age), 99, action);
  return { score: s.score, out: s.outcomes[0], left: s.items.length };
};

describe("rescue game", () => {
  it("is the same game for the same seed", () => {
    expect(newGame(1)).toEqual(newGame(1));
    expect(newGame(2).order).not.toEqual(newGame(1).order);
    expect(newGame(1).items).toHaveLength(1);
  });

  it("knows when food turns", () => {
    expect(stageOf(5_999)).toBe("fresh");
    expect(stageOf(6_000)).toBe("old");
    expect(stageOf(11_999)).toBe("old");
    expect(stageOf(12_000)).toBe("spoiled");
  });

  it("scores fresh food", () => {
    expect(play("pear", 0, "eat")).toMatchObject({ score: 10, out: { result: "eaten" }, left: 0 });
    expect(play("pear", 0, "cook")).toMatchObject({ score: 5, out: { result: "rescued" } });
    expect(play("pear", 0, "freeze")).toMatchObject({ score: 5, out: { result: "rescued" } });
    expect(play("pear", 0, "compost")).toMatchObject({ score: -5, out: { result: "wasted" } });
  });

  it("scores food that's getting old", () => {
    expect(play("pear", 7_000, "cook")).toMatchObject({ score: 15, out: { result: "rescued", stage: "old" } });
    expect(play("pear", 7_000, "eat")).toMatchObject({ score: 5, out: { result: "eaten" } });
    expect(play("carrot", 7_000, "freeze")).toMatchObject({ score: 0, out: { result: "too-late" } });
    expect(play("carrot", 7_000, "compost")).toMatchObject({ score: -5, out: { result: "wasted" } });
  });

  it("scores spoiled food", () => {
    expect(play("pear", 13_000, "compost")).toMatchObject({ score: 3, out: { result: "composted", stage: "spoiled" } });
    expect(play("pear", 13_000, "eat")).toMatchObject({ score: 0, out: { result: "too-late" } });
    expect(play("pear", 13_000, "cook")).toMatchObject({ score: 0, out: { result: "too-late" } });
  });

  it("never crowds the screen", () => {
    let s = newGame(3);
    for (let t = 0; t < 60_000; t += 100) {
      s = tick(s, 100);
      expect(s.items.length).toBeLessThanOrEqual(MAX_ON_SCREEN);
    }
  });

  it("bins food left too long", () => {
    let s = oneItem("bread", 0);
    s = { ...s, untilSpawn: 1e9 };
    s = tick(s, BIN_MS - 1);
    expect(s.items).toHaveLength(1);
    s = tick(s, 1);
    expect(s.items).toHaveLength(0);
    expect(s.outcomes[0]).toMatchObject({ foodId: "bread", action: "binned", result: "wasted", points: -5 });
    expect(s.score).toBe(-5);
  });

  it("ends after two minutes and bins what's left", () => {
    let s = newGame(4);
    for (let t = 0; t < ROUND_MS; t += 500) s = tick(s, 500);
    expect(s.over).toBe(true);
    expect(s.items).toHaveLength(0);
    const after = tick(s, 5_000);
    expect(after).toEqual(s);
  });

  it("ignores a food that's already gone", () => {
    const s = newGame(5);
    expect(act(s, 12345, "eat")).toBe(s);
  });
});
