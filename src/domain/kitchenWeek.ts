/**
 * "Kitchen Week": a school kitchen's week, for the students' game.
 *
 * 1. The player reads the last three months: what the kitchen ordered for a week of lunches, what
 *    was eaten, what went in the bin, and when it ran out.
 * 2. They order this week's food for 100 students and 20 teachers. It arrives on Monday.
 * 3. Monday to Friday they serve lunch. After each lunch, some food starts to spoil, even when the
 *    order was right. They take it to the oven, the compost or the bin. Food that is only getting
 *    old can be cooked and still served; mouldy food can only be composted.
 * 4. After Friday, food left over from ordering too much is wasted, and the week is scored.
 *
 * Pure and deterministic, so it's fully unit-tested; the 3D kitchen only draws this state.
 */

export type KitchenFoodId = "banana" | "bread" | "apple" | "milk" | "carrot" | "tomato";

export const STUDENTS = 100;
export const TEACHERS = 20;
export const PEOPLE = STUDENTS + TEACHERS;
export const SCHOOL_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"] as const;
/** after Friday: the week is over */
export const END_DAY = SCHOOL_DAYS.length;
const MAX_ORDER = 2000;

export type KitchenFood = {
  id: KitchenFoodId;
  name: string;
  /** plural, for counts: "8 bananas" */
  units: string;
  /** what one costs the school, € */
  unitEur: number;
  /** who eats it, and how much: "everyone, 1 a day" */
  who: string;
  /** how many are eaten at lunch each day */
  perDay: number;
  /** what the kitchen has ordered every week, out of habit */
  habit: number;
  /** what the kitchen cooks it into when it's getting old */
  recipe: string;
};

/** Out of habit, the kitchen orders too much of everything but tomatoes, which run out. */
export const KITCHEN_FOODS: KitchenFood[] = [
  { id: "bread", name: "Bread rolls", units: "rolls", unitEur: 0.3, who: "everyone, 1 a day", perDay: 120, habit: 700, recipe: "croutons" },
  { id: "milk", name: "Milk", units: "cartons", unitEur: 0.4, who: "students only, 1 a day", perDay: 100, habit: 560, recipe: "pancakes" },
  { id: "apple", name: "Apples", units: "apples", unitEur: 0.3, who: "everyone, 2 a week", perDay: 48, habit: 300, recipe: "apple crumble" },
  { id: "banana", name: "Bananas", units: "bananas", unitEur: 0.25, who: "everyone, 1 a week", perDay: 24, habit: 160, recipe: "banana bread" },
  { id: "carrot", name: "Carrots", units: "carrots", unitEur: 0.1, who: "everyone, 3 a week", perDay: 72, habit: 420, recipe: "carrot soup" },
  { id: "tomato", name: "Tomatoes", units: "tomatoes", unitEur: 0.3, who: "everyone, 2 a week", perDay: 48, habit: 220, recipe: "tomato sauce" },
];

const BY_ID = new Map(KITCHEN_FOODS.map((f) => [f.id, f]));
export const foodOf = (id: KitchenFoodId): KitchenFood => BY_ID.get(id)!;
/** what 120 people really eat in a week: the exact order */
export const weekNeed = (id: KitchenFoodId) => foodOf(id).perDay * END_DAY;

export type Counts = Record<KitchenFoodId, number>;
export type Order = Partial<Record<KitchenFoodId, number>>;
const counts = (fn: (f: KitchenFood) => number): Counts => Object.fromEntries(KITCHEN_FOODS.map((f) => [f.id, fn(f)])) as Counts;
const money = (n: number) => Math.round(n * 100) / 100;
const clampOrder = (n: number) => Math.max(0, Math.min(MAX_ORDER, Math.round(Number.isFinite(n) ? n : 0)));

/** Kitchen Zero's order: exactly what 120 people eat in a week. */
export const exactOrder = (): Counts => counts((f) => weekNeed(f.id));

/**
 * The last three months: a normal week's lunches in each. How many were wanted wobbles a little,
 * but on average it's exactly the week's need. The kitchen ordered `habit` every time.
 */
const WOBBLE: Record<KitchenFoodId, number[]> = {
  bread: [10, -20, 10],
  milk: [-10, 0, 10],
  apple: [10, -10, 0],
  banana: [5, 0, -5],
  carrot: [-10, 20, -10],
  tomato: [0, 10, -10],
};
export const PAST_MONTHS = ["September", "October", "November"] as const;
export type PastWeek = { foodId: KitchenFoodId; ordered: number; wanted: number; eaten: number; binned: number; ranOut: number };
export const PAST_WEEKS: PastWeek[][] = PAST_MONTHS.map((_, m) =>
  KITCHEN_FOODS.map((f) => {
    const wanted = weekNeed(f.id) + WOBBLE[f.id][m];
    const ordered = f.habit;
    const eaten = Math.min(ordered, wanted);
    return { foodId: f.id, ordered, wanted, eaten, binned: ordered - eaten, ranOut: wanted - eaten };
  }),
);

export type Stage = "fresh" | "old" | "spoiled";
export type Station = "cook" | "compost" | "bin";

/**
 * After each day's lunch, one food starts to spoil. "old" food comes out of this week's delivery
 * and can still be cooked and served. "spoiled" food was already in the kitchen (last week's
 * leftovers), so it never costs this week's lunch: it can only be composted.
 */
export type SurpriseKind = { foodId: KitchenFoodId; units: number; stage: "old" | "spoiled"; text: string };
export const SURPRISES: SurpriseKind[] = [
  { foodId: "banana", units: 10, stage: "old", text: "bananas got brown spots" },
  { foodId: "bread", units: 30, stage: "old", text: "rolls went hard" },
  { foodId: "tomato", units: 12, stage: "spoiled", text: "tomatoes left from last week went mouldy" },
  { foodId: "carrot", units: 20, stage: "old", text: "carrots went soft and bendy" },
  { foodId: "apple", units: 6, stage: "spoiled", text: "apples rolled under the counter and went rotten" },
];

export type Surprise = { id: number; foodId: KitchenFoodId; units: number; stage: "old" | "spoiled"; text: string; fromStock: boolean };
export type Outcome = {
  foodId: KitchenFoodId;
  units: number;
  stage: Stage;
  /** auto-bin: a surprise nobody dealt with; left-over: ordered too much, still there after Friday */
  station: Station | "auto-bin" | "left-over";
  result: "saved" | "good-compost" | "wasted" | "too-late";
  eur: number;
  day: number;
};
export type KitchenWeek = {
  /** 0–4 Monday–Friday, 5 after Friday */
  day: number;
  /** today's lunch has been served */
  served: boolean;
  /** the player's order, null until it's written */
  order: Counts | null;
  /** food from the order still in the kitchen */
  stock: Counts;
  /** today's spoiling food, after lunch, until it's dealt with */
  surprise: Surprise | null;
  eaten: Counts;
  /** portions wanted at lunch when there was none left */
  ranOut: Counts;
  outcomes: Outcome[];
  nextId: number;
};

export function newWeek(): KitchenWeek {
  return {
    day: 0,
    served: false,
    order: null,
    stock: counts(() => 0),
    surprise: null,
    eaten: counts(() => 0),
    ranOut: counts(() => 0),
    outcomes: [],
    nextId: 1,
  };
}

/** The order arrives on Monday morning. */
export function placeOrder(s: KitchenWeek, order: Order): KitchenWeek {
  if (s.order || s.day !== 0) return s;
  const placed = counts((f) => clampOrder(order[f.id] ?? 0));
  return { ...s, order: placed, stock: { ...placed } };
}

/** Lunch: everyone eats their share, as long as there is some. Then today's food starts to spoil. */
export function serveLunch(s: KitchenWeek): KitchenWeek {
  if (!s.order || s.served || s.day >= END_DAY) return s;
  const stock = { ...s.stock };
  const eaten = { ...s.eaten };
  const ranOut = { ...s.ranOut };
  for (const f of KITCHEN_FOODS) {
    const n = Math.min(stock[f.id], f.perDay);
    stock[f.id] -= n;
    eaten[f.id] += n;
    ranOut[f.id] += f.perDay - n;
  }
  let surprise: Surprise | null = null;
  let nextId = s.nextId;
  const kind = SURPRISES[s.day];
  const fromStock = kind.stage === "old";
  const units = fromStock ? Math.min(kind.units, stock[kind.foodId]) : kind.units;
  if (units > 0) {
    surprise = { id: nextId++, foodId: kind.foodId, units, stage: kind.stage, text: kind.text, fromStock };
    if (fromStock) stock[kind.foodId] -= units;
  }
  return { ...s, served: true, stock, eaten, ranOut, surprise, nextId };
}

function judge(stage: Stage, station: Station): Outcome["result"] {
  if (station === "bin") return "wasted";
  if (station === "compost") return stage === "spoiled" ? "good-compost" : "wasted";
  return stage === "spoiled" ? "too-late" : "saved";
}

/** The right place for a surprise: getting old → oven, mouldy → compost. */
export const rightStation = (stage: Stage): Station => (stage === "spoiled" ? "compost" : "cook");

/**
 * The player takes today's spoiling food to the oven, the compost or the bin. Cooked food goes back
 * into the week's food: it's served as banana bread, croutons or soup. Mouldy food can't be cooked.
 */
export function handle(s: KitchenWeek, station: Station): KitchenWeek {
  const p = s.surprise;
  if (!p) return s;
  const food = foodOf(p.foodId);
  const result = judge(p.stage, station);
  const eur = result === "too-late" ? 0 : money(p.units * food.unitEur);
  const outcome: Outcome = { foodId: p.foodId, units: p.units, stage: p.stage, station, result, eur, day: s.day };
  if (result === "too-late") return { ...s, outcomes: [...s.outcomes, outcome] };
  const stock = result === "saved" && p.fromStock ? { ...s.stock, [p.foodId]: s.stock[p.foodId] + p.units } : s.stock;
  return { ...s, stock, surprise: null, outcomes: [...s.outcomes, outcome] };
}

/**
 * The day ends. Spoiling food nobody dealt with goes in the bin. After Friday, whatever is left
 * from the order is wasted.
 */
export function nextDay(s: KitchenWeek): KitchenWeek {
  if (s.day >= END_DAY || !s.served) return s;
  const outcomes = [...s.outcomes];
  if (s.surprise) {
    const p = s.surprise;
    outcomes.push({ foodId: p.foodId, units: p.units, stage: p.stage, station: "auto-bin", result: "wasted", eur: money(p.units * foodOf(p.foodId).unitEur), day: s.day });
  }
  const day = s.day + 1;
  if (day < END_DAY) return { ...s, day, served: false, surprise: null, outcomes };
  for (const f of KITCHEN_FOODS) {
    const n = s.stock[f.id];
    if (n > 0) outcomes.push({ foodId: f.id, units: n, stage: "fresh", station: "left-over", result: "wasted", eur: money(n * f.unitEur), day });
  }
  return { ...s, day, served: false, surprise: null, stock: counts(() => 0), outcomes };
}

/** How close an order is to the exact one, 0–100 (100 = every food exact). */
export function orderAccuracy(order: Order): number {
  const parts = KITCHEN_FOODS.map((f) => {
    const want = weekNeed(f.id);
    return Math.max(0, 1 - Math.abs((order[f.id] ?? 0) - want) / want);
  });
  return Math.round((parts.reduce((a, b) => a + b, 0) / parts.length) * 100);
}

export function weekTotals(s: KitchenWeek) {
  const sum = (r: Outcome["result"]) => money(s.outcomes.filter((o) => o.result === r).reduce((n, o) => n + o.eur, 0));
  const withoutLunch = KITCHEN_FOODS.reduce((n, f) => n + s.ranOut[f.id], 0);
  const decided = s.outcomes.filter((o) => o.station !== "left-over" && o.result !== "too-late");
  const rescues = decided.filter((o) => o.result === "saved" || o.result === "good-compost").length;
  const leftOverEur = money(s.outcomes.filter((o) => o.station === "left-over").reduce((n, o) => n + o.eur, 0));
  return { savedEur: sum("saved"), wastedEur: sum("wasted"), compostedEur: sum("good-compost"), withoutLunch, rescues, surprises: decided.length, leftOverEur };
}
