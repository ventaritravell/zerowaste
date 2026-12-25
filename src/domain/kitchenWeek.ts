/**
 * "Kitchen Week": a school kitchen's week, for the students' game. The week's order arrives in two
 * halves, on Monday and Wednesday. Lunch eats each food's daily amount (oldest first), and what's
 * left ages on the counter until the player cooks it, composts it or bins it. What is still there
 * after Thursday's lunch is wasted. On Friday the player writes next week's order.
 * Pure and deterministic, so it's fully unit-tested; the 3D kitchen only draws this state.
 */

export type KitchenFoodId = "banana" | "bread" | "apple" | "milk" | "carrot" | "tomato";

export type KitchenFood = {
  id: KitchenFoodId;
  name: string;
  /** plural, for counts: "28 bananas" */
  units: string;
  /** what one costs the school, € */
  unitEur: number;
  /** how many the children eat at lunch each day */
  perDay: number;
  /** days it stays fresh after delivery */
  freshDays: number;
  /** days it's then getting old, before it spoils */
  oldDays: number;
  /** this week's order, made out of habit */
  startOrder: number;
  /** what the kitchen cooks it into when it's getting old */
  recipe: string;
};

/** Bananas and bread are over-ordered, tomatoes under-ordered, milk is right. */
export const KITCHEN_FOODS: KitchenFood[] = [
  { id: "banana", name: "Bananas", units: "bananas", unitEur: 0.25, perDay: 6, freshDays: 1, oldDays: 1, startOrder: 40, recipe: "banana bread" },
  { id: "bread", name: "Bread", units: "loaves", unitEur: 1.5, perDay: 5, freshDays: 1, oldDays: 1, startOrder: 30, recipe: "toast and croutons" },
  { id: "apple", name: "Apples", units: "apples", unitEur: 0.3, perDay: 8, freshDays: 3, oldDays: 2, startOrder: 36, recipe: "apple crumble" },
  { id: "milk", name: "Milk", units: "cartons", unitEur: 1, perDay: 6, freshDays: 2, oldDays: 1, startOrder: 24, recipe: "pancakes" },
  { id: "carrot", name: "Carrots", units: "carrots", unitEur: 0.15, perDay: 10, freshDays: 3, oldDays: 2, startOrder: 50, recipe: "carrot soup" },
  { id: "tomato", name: "Tomatoes", units: "tomatoes", unitEur: 0.3, perDay: 6, freshDays: 2, oldDays: 2, startOrder: 20, recipe: "tomato sauce" },
];

export const SCHOOL_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday"] as const;
/** day index of Friday, when the order is written */
export const ORDER_DAY = SCHOOL_DAYS.length;
/** day index of the second delivery (Wednesday) */
export const SECOND_DELIVERY_DAY = 2;

export type Stage = "fresh" | "old" | "spoiled";
export type Station = "cook" | "compost" | "bin";
export type Pile = { id: number; foodId: KitchenFoodId; units: number; age: number };
export type Outcome = {
  foodId: KitchenFoodId;
  units: number;
  stage: Stage;
  /** auto-bin: spoiled food left out overnight; left-over: still on the counter after Thursday */
  station: Station | "auto-bin" | "left-over";
  result: "saved" | "good-compost" | "wasted" | "too-late";
  eur: number;
};
type Counts = Record<KitchenFoodId, number>;
export type KitchenWeek = {
  /** 0–3 Monday–Thursday, 4 Friday */
  day: number;
  piles: Pile[];
  delivered: Counts;
  eaten: Counts;
  /** children who wanted it at lunch but it had run out */
  ranOut: Counts;
  /** what arrives on Wednesday */
  secondHalf: Counts;
  outcomes: Outcome[];
  nextId: number;
};

const BY_ID = new Map(KITCHEN_FOODS.map((f) => [f.id, f]));
export const foodOf = (id: KitchenFoodId): KitchenFood => BY_ID.get(id)!;
const zero = (): Counts => Object.fromEntries(KITCHEN_FOODS.map((f) => [f.id, 0])) as Counts;
const money = (n: number) => Math.round(n * 100) / 100;

export function stageOf(food: KitchenFood, age: number): Stage {
  return age < food.freshDays ? "fresh" : age < food.freshDays + food.oldDays ? "old" : "spoiled";
}

/** The exact amount: what the children eat in a school week. */
export const needed = (food: KitchenFood) => food.perDay * SCHOOL_DAYS.length;

/** Lunch: each food's daily amount is eaten, oldest pile first, never spoiled food. */
function lunch(s: KitchenWeek): KitchenWeek {
  const eaten = { ...s.eaten };
  const ranOut = { ...s.ranOut };
  const piles = s.piles.map((p) => ({ ...p }));
  for (const f of KITCHEN_FOODS) {
    let want = f.perDay;
    const mine = piles.filter((p) => p.foodId === f.id && stageOf(f, p.age) !== "spoiled").sort((a, b) => b.age - a.age);
    for (const p of mine) {
      const take = Math.min(want, p.units);
      p.units -= take;
      want -= take;
      eaten[f.id] += take;
    }
    ranOut[f.id] += want;
  }
  return { ...s, piles: piles.filter((p) => p.units > 0), eaten, ranOut };
}

export type Order = Partial<Record<KitchenFoodId, number>>;

/** The week starts with Monday's half of the order delivered and Monday's lunch served. */
export function newWeek(order: Order = {}): KitchenWeek {
  const delivered = zero();
  const secondHalf = zero();
  const piles: Pile[] = [];
  for (const f of KITCHEN_FOODS) {
    const total = Math.max(0, Math.round(order[f.id] ?? f.startOrder));
    const monday = Math.ceil(total / 2);
    delivered[f.id] = total;
    secondHalf[f.id] = total - monday;
    if (monday > 0) piles.push({ id: piles.length + 1, foodId: f.id, units: monday, age: 0 });
  }
  return lunch({ day: 0, piles, delivered, secondHalf, eaten: zero(), ranOut: zero(), outcomes: [], nextId: piles.length + 1 });
}

function judge(stage: Stage, station: Station): Outcome["result"] {
  if (station === "bin") return "wasted";
  if (station === "compost") return stage === "spoiled" ? "good-compost" : "wasted";
  return stage === "spoiled" ? "too-late" : "saved";
}

/** The player takes a pile to the oven, the compost or the bin. */
export function handle(s: KitchenWeek, pileId: number, station: Station): KitchenWeek {
  if (s.day >= ORDER_DAY) return s;
  const pile = s.piles.find((p) => p.id === pileId);
  if (!pile) return s;
  const food = foodOf(pile.foodId);
  const stage = stageOf(food, pile.age);
  const result = judge(stage, station);
  const eur = result === "too-late" ? 0 : money(pile.units * food.unitEur);
  const outcome: Outcome = { foodId: pile.foodId, units: pile.units, stage, station, result, eur };
  const piles = result === "too-late" ? s.piles : s.piles.filter((p) => p.id !== pileId);
  return { ...s, piles, outcomes: [...s.outcomes, outcome] };
}

/**
 * Night falls: spoiled piles left out go in the bin and the rest ages a day. Then the next morning:
 * Wednesday's delivery arrives and lunch is served; on Friday, whatever is left is wasted.
 */
export function nextDay(s: KitchenWeek): KitchenWeek {
  if (s.day >= ORDER_DAY) return s;
  const binned: Outcome[] = s.piles
    .filter((p) => stageOf(foodOf(p.foodId), p.age) === "spoiled")
    .map((p) => {
      const food = foodOf(p.foodId);
      return { foodId: p.foodId, units: p.units, stage: "spoiled", station: "auto-bin", result: "wasted", eur: money(p.units * food.unitEur) };
    });
  const piles = s.piles.filter((p) => stageOf(foodOf(p.foodId), p.age) !== "spoiled").map((p) => ({ ...p, age: p.age + 1 }));
  const day = s.day + 1;
  let nextId = s.nextId;
  if (day === SECOND_DELIVERY_DAY) {
    for (const f of KITCHEN_FOODS) if (s.secondHalf[f.id] > 0) piles.push({ id: nextId++, foodId: f.id, units: s.secondHalf[f.id], age: 0 });
  }
  const next = { ...s, day, piles, nextId, outcomes: [...s.outcomes, ...binned] };
  if (day < ORDER_DAY) return lunch(next);
  const leftOver: Outcome[] = piles.map((p) => {
    const food = foodOf(p.foodId);
    return { foodId: p.foodId, units: p.units, stage: stageOf(food, p.age), station: "left-over", result: "wasted", eur: money(p.units * food.unitEur) };
  });
  return { ...next, piles: [], outcomes: [...next.outcomes, ...leftOver] };
}

/** How close an order is to the exact amount, 0–100 (100 = every food exact). */
export function orderAccuracy(order: Order): number {
  const parts = KITCHEN_FOODS.map((f) => {
    const need = needed(f);
    return Math.max(0, 1 - Math.abs((order[f.id] ?? 0) - need) / need);
  });
  return Math.round((parts.reduce((a, b) => a + b, 0) / parts.length) * 100);
}

export function weekTotals(s: KitchenWeek) {
  const sum = (r: Outcome["result"]) => money(s.outcomes.filter((o) => o.result === r).reduce((n, o) => n + o.eur, 0));
  return { savedEur: sum("saved"), wastedEur: sum("wasted"), compostedEur: sum("good-compost") };
}
