import { KIDS_FOODS, type GameAction } from "./kidsFacts";

export const ROUND_MS = 120_000;
export const SPAWN_MS = 4_000;
/** age at which a food starts getting old */
export const FRESH_MS = 6_000;
/** age at which it's spoiled */
export const OLD_MS = 12_000;
/** age at which spoiled food goes in the bin by itself */
export const BIN_MS = 18_000;
export const MAX_ON_SCREEN = 4;

export type Stage = "fresh" | "old" | "spoiled";
export type Item = { key: number; foodId: string; age: number };
export type Outcome = {
  foodId: string;
  stage: Stage;
  action: GameAction | "binned";
  points: number;
  result: "rescued" | "eaten" | "composted" | "wasted" | "too-late";
};
export type GameState = {
  elapsed: number;
  nextKey: number;
  untilSpawn: number;
  order: string[];
  items: Item[];
  score: number;
  outcomes: Outcome[];
  over: boolean;
};

/** Small seeded random numbers, so a game can be replayed in tests. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function newGame(seed: number): GameState {
  const rand = mulberry32(seed);
  const order = KIDS_FOODS.map((f) => f.id);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return {
    elapsed: 0, nextKey: 1, untilSpawn: SPAWN_MS, order,
    items: [{ key: 0, foodId: order[0], age: 0 }],
    score: 0, outcomes: [], over: false,
  };
}

export function stageOf(age: number): Stage {
  return age < FRESH_MS ? "fresh" : age < OLD_MS ? "old" : "spoiled";
}

const binned = (i: Item): Outcome => ({ foodId: i.foodId, stage: "spoiled", action: "binned", points: -5, result: "wasted" });

/** Time passes: food ages, new food arrives, food left too long goes in the bin. */
export function tick(s: GameState, ms: number): GameState {
  if (s.over) return s;
  const elapsed = Math.min(ROUND_MS, s.elapsed + ms);
  let items = s.items.map((i) => ({ ...i, age: i.age + ms }));
  const gone = items.filter((i) => i.age >= BIN_MS);
  items = items.filter((i) => i.age < BIN_MS);
  const outcomes = [...s.outcomes, ...gone.map(binned)];
  let { nextKey } = s;
  let untilSpawn = s.untilSpawn - ms;
  const over = elapsed >= ROUND_MS;
  if (!over) {
    while (untilSpawn <= 0 && items.length < MAX_ON_SCREEN) {
      items.push({ key: nextKey, foodId: s.order[nextKey % s.order.length], age: 0 });
      nextKey++;
      untilSpawn += SPAWN_MS;
    }
    if (untilSpawn < 0) untilSpawn = 0;
  } else {
    outcomes.push(...items.map(binned));
    items = [];
  }
  const score = outcomes.reduce((n, o) => n + o.points, 0);
  return { ...s, elapsed, items, outcomes, nextKey, untilSpawn, score, over };
}

function judge(foodId: string, stage: Stage, action: GameAction): Pick<Outcome, "points" | "result"> {
  if (stage === "spoiled") return action === "compost" ? { points: 3, result: "composted" } : { points: 0, result: "too-late" };
  if (action === "compost") return { points: -5, result: "wasted" };
  if (stage === "fresh") return action === "eat" ? { points: 10, result: "eaten" } : { points: 5, result: "rescued" };
  if (action === "eat") return { points: 5, result: "eaten" };
  const food = KIDS_FOODS.find((f) => f.id === foodId);
  return food?.rescue.includes(action) ? { points: 15, result: "rescued" } : { points: 0, result: "too-late" };
}

/** The player eats, cooks, freezes or composts one food. */
export function act(s: GameState, key: number, action: GameAction): GameState {
  const item = s.items.find((i) => i.key === key);
  if (!item || s.over) return s;
  const stage = stageOf(item.age);
  const outcome: Outcome = { foodId: item.foodId, stage, action, ...judge(item.foodId, stage, action) };
  return { ...s, items: s.items.filter((i) => i.key !== key), outcomes: [...s.outcomes, outcome], score: s.score + outcome.points };
}
