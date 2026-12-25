/**
 * "Kitchen Week": a school kitchen's week, for the students' game.
 *
 * Before Monday, the player reads the last four weeks (what the kitchen ordered, what the children
 * ate) and writes Monday's order, which has to last until Tuesday's lunch. Each day the player serves lunch: when a food
 * has two batches they choose which one the cooks use (oldest first saves it). After lunch the
 * leftovers age on the counter until the player cooks them, composts them, bins them or keeps them
 * for tomorrow. On Tuesday the player writes Wednesday's order; it arrives Wednesday morning and has
 * to last until Thursday's lunch. On Friday, whatever is left is wasted and the week is scored.
 *
 * Pure and deterministic, so it's fully unit-tested; the 3D kitchen only draws this state.
 */

export type KitchenFoodId = "banana" | "bread" | "apple" | "milk" | "carrot" | "tomato";

export type KitchenFood = {
  id: KitchenFoodId;
  name: string;
  /** plural, for counts: "8 bananas" */
  units: string;
  /** what one costs the school, € */
  unitEur: number;
  /** how many the children eat at lunch each day */
  perDay: number;
  /** days it stays fresh after delivery */
  freshDays: number;
  /** days it's then getting old, before it spoils */
  oldDays: number;
  /** what the kitchen has been ordering every Monday, out of habit, for Monday and Tuesday */
  habit: number;
  /** what the kitchen cooks it into when it's getting old */
  recipe: string;
};

/** Out of habit, bananas, bread, apples and carrots are over-ordered; tomatoes are under-ordered. */
export const KITCHEN_FOODS: KitchenFood[] = [
  { id: "banana", name: "Bananas", units: "bananas", unitEur: 0.25, perDay: 6, freshDays: 1, oldDays: 1, habit: 20, recipe: "banana bread" },
  { id: "bread", name: "Bread", units: "loaves", unitEur: 1.5, perDay: 5, freshDays: 1, oldDays: 1, habit: 14, recipe: "toast and croutons" },
  { id: "apple", name: "Apples", units: "apples", unitEur: 0.3, perDay: 8, freshDays: 2, oldDays: 1, habit: 24, recipe: "apple crumble" },
  { id: "milk", name: "Milk", units: "cartons", unitEur: 1, perDay: 6, freshDays: 2, oldDays: 1, habit: 16, recipe: "pancakes" },
  { id: "carrot", name: "Carrots", units: "carrots", unitEur: 0.15, perDay: 10, freshDays: 3, oldDays: 1, habit: 30, recipe: "carrot soup" },
  { id: "tomato", name: "Tomatoes", units: "tomatoes", unitEur: 0.3, perDay: 6, freshDays: 2, oldDays: 1, habit: 10, recipe: "tomato sauce" },
];

/**
 * The last four weeks: how many children wanted each food at Monday and Tuesday lunch. The numbers
 * wobble from week to week, but on average it's two days of `perDay`, which is what this week's
 * children eat. The kitchen ordered `habit` every week.
 */
const WOBBLE: Record<KitchenFoodId, number[]> = {
  banana: [1, -1, 0, 0],
  bread: [0, 1, -1, 0],
  apple: [2, -1, 0, -1],
  milk: [-1, 0, 1, 0],
  carrot: [1, 1, -2, 0],
  tomato: [0, 1, 0, -1],
};
export type PastWeek = { foodId: KitchenFoodId; ordered: number; wanted: number; eaten: number; leftOver: number; without: number };
export const PAST_WEEKS: PastWeek[][] = [0, 1, 2, 3].map((w) =>
  KITCHEN_FOODS.map((f) => {
    const wanted = f.perDay * 2 + WOBBLE[f.id][w];
    const ordered = f.habit;
    const eaten = Math.min(ordered, wanted);
    return { foodId: f.id, ordered, wanted, eaten, leftOver: ordered - eaten, without: wanted - eaten };
  }),
);

export const SCHOOL_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday"] as const;
/** Tuesday: the player writes Wednesday's order */
export const ORDER_DAY = 1;
/** Wednesday: the player's order arrives */
export const DELIVERY_DAY = 2;
/** Friday: the week is over */
export const END_DAY = SCHOOL_DAYS.length;
const MAX_ORDER = 200;

export type Stage = "fresh" | "old" | "spoiled";
export type Station = "cook" | "compost" | "bin";
/** batch: the day it was delivered (0 Monday, 2 Wednesday) */
export type Pile = { id: number; foodId: KitchenFoodId; units: number; age: number; batch: number };
export type Outcome = {
  foodId: KitchenFoodId;
  units: number;
  stage: Stage;
  /** auto-bin: spoiled food left out overnight; left-over: still on the counter on Friday */
  station: Station | "auto-bin" | "left-over";
  result: "saved" | "good-compost" | "wasted" | "too-late";
  eur: number;
  day: number;
};
export type Counts = Record<KitchenFoodId, number>;
export type Order = Partial<Record<KitchenFoodId, number>>;
export type KitchenWeek = {
  /** 0–3 Monday–Thursday, 4 Friday */
  day: number;
  /** today's lunch has been served */
  served: boolean;
  piles: Pile[];
  delivered: Counts;
  eaten: Counts;
  /** children who wanted it at lunch but it had run out (or only spoiled food was left) */
  ranOut: Counts;
  outcomes: Outcome[];
  /** the player's Monday order (null until it's written), and what Kitchen Zero would have ordered */
  mondayOrder: Counts | null;
  mondaySuggested: Counts | null;
  /** the player's Wednesday order, and what Kitchen Zero would have ordered */
  order: Counts | null;
  suggested: Counts | null;
  /** lunches where a food had two good batches: how often the oldest was served first */
  batchPicks: { good: number; total: number };
  nextId: number;
};

const BY_ID = new Map(KITCHEN_FOODS.map((f) => [f.id, f]));
export const foodOf = (id: KitchenFoodId): KitchenFood => BY_ID.get(id)!;
const counts = (fn: (f: KitchenFood) => number): Counts => Object.fromEntries(KITCHEN_FOODS.map((f) => [f.id, fn(f)])) as Counts;
const money = (n: number) => Math.round(n * 100) / 100;
const clampOrder = (n: number) => Math.max(0, Math.min(MAX_ORDER, Math.round(Number.isFinite(n) ? n : 0)));

export function stageOf(food: KitchenFood, age: number): Stage {
  return age < food.freshDays ? "fresh" : age < food.freshDays + food.oldDays ? "old" : "spoiled";
}
const edible = (p: Pile) => stageOf(foodOf(p.foodId), p.age) !== "spoiled";

/** Sunday: an empty kitchen, waiting for Monday's order. */
export function newWeek(): KitchenWeek {
  return {
    day: 0,
    served: false,
    piles: [],
    delivered: counts(() => 0),
    eaten: counts(() => 0),
    ranOut: counts(() => 0),
    outcomes: [],
    mondayOrder: null,
    mondaySuggested: null,
    order: null,
    suggested: null,
    batchPicks: { good: 0, total: 0 },
    nextId: 1,
  };
}

/** Kitchen Zero's Monday order: two days of lunch, from an empty kitchen. */
export const suggestMonday = (): Counts => counts((f) => smallestDelivery(f, [], 0, DELIVERY_DAY));

/** The player's Monday order arrives on Monday morning, before lunch. */
export function orderMonday(s: KitchenWeek, order: Order): KitchenWeek {
  if (s.day !== 0 || s.mondayOrder || s.served) return s;
  const mondayOrder = counts((f) => clampOrder(order[f.id] ?? 0));
  let nextId = s.nextId;
  const piles: Pile[] = [];
  for (const f of KITCHEN_FOODS) if (mondayOrder[f.id] > 0) piles.push({ id: nextId++, foodId: f.id, units: mondayOrder[f.id], age: 0, batch: 0 });
  return { ...s, piles, nextId, delivered: { ...mondayOrder }, mondayOrder, mondaySuggested: suggestMonday() };
}

/** Foods with two good batches this morning: the player chooses which one lunch uses first. */
export function choicesNeeded(s: KitchenWeek): KitchenFoodId[] {
  if (s.served || s.day >= END_DAY || !s.mondayOrder) return [];
  return KITCHEN_FOODS.filter((f) => s.piles.filter((p) => p.foodId === f.id && edible(p)).length > 1).map((f) => f.id);
}

/** Eats one day's lunch from the piles, `first` before the rest (oldest first). Mutates the copies it's given. */
function eat(food: KitchenFood, piles: Pile[], first: Pile | undefined) {
  let want = food.perDay;
  const rest = piles.filter((p) => p !== first && edible(p)).sort((a, b) => b.age - a.age);
  for (const p of first ? [first, ...rest] : rest) {
    const take = Math.min(want, p.units);
    p.units -= take;
    want -= take;
  }
  return { eaten: food.perDay - want, short: want };
}

/** Lunch: each food's daily amount is served, from the chosen batch first (by default the oldest). */
export function serveLunch(s: KitchenWeek, picks: Partial<Record<KitchenFoodId, number>>): KitchenWeek {
  if (s.served || s.day >= END_DAY || !s.mondayOrder) return s;
  const piles = s.piles.map((p) => ({ ...p }));
  const eaten = { ...s.eaten };
  const ranOut = { ...s.ranOut };
  const batchPicks = { ...s.batchPicks };
  for (const f of KITCHEN_FOODS) {
    const mine = piles.filter((p) => p.foodId === f.id);
    const good = mine.filter(edible);
    const oldest = good.reduce<Pile | undefined>((a, p) => (!a || p.age > a.age ? p : a), undefined);
    const chosen = good.find((p) => p.id === picks[f.id]) ?? oldest;
    if (good.length > 1) {
      batchPicks.total++;
      if (chosen && oldest && chosen.age === oldest.age) batchPicks.good++;
    }
    const r = eat(f, mine, chosen);
    eaten[f.id] += r.eaten;
    ranOut[f.id] += r.short;
  }
  return { ...s, served: true, piles: piles.filter((p) => p.units > 0), eaten, ranOut, batchPicks };
}

function judge(stage: Stage, station: Station): Outcome["result"] {
  if (station === "bin") return "wasted";
  if (station === "compost") return stage === "spoiled" ? "good-compost" : "wasted";
  return stage === "spoiled" ? "too-late" : "saved";
}

/**
 * The player takes a pile to the oven, the compost or the bin, at any time of the day. Taking good
 * food away before lunch means the children have less to eat.
 */
export function handle(s: KitchenWeek, pileId: number, station: Station): KitchenWeek {
  if (s.day >= END_DAY) return s;
  const pile = s.piles.find((p) => p.id === pileId);
  if (!pile) return s;
  const food = foodOf(pile.foodId);
  const stage = stageOf(food, pile.age);
  const result = judge(stage, station);
  const eur = result === "too-late" ? 0 : money(pile.units * food.unitEur);
  const outcome: Outcome = { foodId: pile.foodId, units: pile.units, stage, station, result, eur, day: s.day };
  const piles = result === "too-late" ? s.piles : s.piles.filter((p) => p.id !== pileId);
  return { ...s, piles, outcomes: [...s.outcomes, outcome] };
}

/** Ages piles by one night, dropping the ones that were already spoiled. */
const overnight = (piles: Pile[]) => piles.filter(edible).map((p) => ({ ...p, age: p.age + 1 }));

/**
 * Kitchen Zero's Wednesday order: for each food, the smallest delivery that, with what is on the
 * counter now and served oldest first, feeds every child on Wednesday and Thursday.
 */
export function suggestOrder(s: KitchenWeek): Counts {
  return counts((f) => smallestDelivery(f, overnight(s.piles.filter((p) => p.foodId === f.id)), DELIVERY_DAY, END_DAY));
}

/** The smallest delivery on `from` that, with `stock` (as it is that morning), feeds every child until `to`. */
function smallestDelivery(f: KitchenFood, stock: Pile[], from: number, to: number): number {
  for (let w = 0; w <= MAX_ORDER; w++) {
    let piles = stock.map((p) => ({ ...p }));
    if (w > 0) piles.push({ id: -1, foodId: f.id, units: w, age: 0, batch: from });
    let short = 0;
    for (let day = from; day < to; day++) {
      if (day > from) piles = overnight(piles);
      short += eat(f, piles, undefined).short;
    }
    if (short === 0) return w;
  }
  return MAX_ORDER;
}

/** Tuesday after lunch: the player's order for Wednesday. */
export function placeOrder(s: KitchenWeek, order: Order): KitchenWeek {
  if (s.day !== ORDER_DAY || !s.served) return s;
  return { ...s, order: counts((f) => clampOrder(order[f.id] ?? 0)), suggested: suggestOrder(s) };
}

/**
 * Night falls: spoiled piles left out go in the bin and the rest ages a day. The next morning
 * Wednesday's delivery arrives; on Friday whatever is left is wasted.
 */
export function nextDay(s: KitchenWeek): KitchenWeek {
  if (s.day >= END_DAY || !s.served || (s.day === ORDER_DAY && !s.order)) return s;
  const binned: Outcome[] = s.piles.filter((p) => !edible(p)).map((p) => {
    const food = foodOf(p.foodId);
    return { foodId: p.foodId, units: p.units, stage: "spoiled", station: "auto-bin", result: "wasted", eur: money(p.units * food.unitEur), day: s.day };
  });
  const day = s.day + 1;
  const piles = overnight(s.piles);
  let nextId = s.nextId;
  const delivered = { ...s.delivered };
  if (day === DELIVERY_DAY && s.order) {
    for (const f of KITCHEN_FOODS) {
      const n = s.order[f.id];
      delivered[f.id] += n;
      if (n > 0) piles.push({ id: nextId++, foodId: f.id, units: n, age: 0, batch: DELIVERY_DAY });
    }
  }
  const next = { ...s, day, served: false, piles, nextId, delivered, outcomes: [...s.outcomes, ...binned] };
  if (day < END_DAY) return next;
  const leftOver: Outcome[] = piles.map((p) => {
    const food = foodOf(p.foodId);
    return { foodId: p.foodId, units: p.units, stage: stageOf(food, p.age), station: "left-over", result: "wasted", eur: money(p.units * food.unitEur), day };
  });
  return { ...next, piles: [], outcomes: [...next.outcomes, ...leftOver] };
}

/** How close an order is to Kitchen Zero's, 0–100 (100 = every food exact). */
export function orderAccuracy(order: Order, suggested: Order): number {
  const parts = KITCHEN_FOODS.map((f) => {
    const want = suggested[f.id] ?? 0;
    return Math.max(0, 1 - Math.abs((order[f.id] ?? 0) - want) / Math.max(want, f.perDay));
  });
  return Math.round((parts.reduce((a, b) => a + b, 0) / parts.length) * 100);
}

/** Both orders together: how close they were to Kitchen Zero's, 0–100. */
export function weekAccuracy(s: KitchenWeek): number {
  const parts = [
    s.mondayOrder && s.mondaySuggested ? orderAccuracy(s.mondayOrder, s.mondaySuggested) : null,
    s.order && s.suggested ? orderAccuracy(s.order, s.suggested) : null,
  ].filter((n): n is number => n !== null);
  return parts.length ? Math.round(parts.reduce((a, b) => a + b, 0) / parts.length) : 0;
}

export function weekTotals(s: KitchenWeek) {
  const sum = (r: Outcome["result"]) => money(s.outcomes.filter((o) => o.result === r).reduce((n, o) => n + o.eur, 0));
  const withoutLunch = KITCHEN_FOODS.reduce((n, f) => n + s.ranOut[f.id], 0);
  return { savedEur: sum("saved"), wastedEur: sum("wasted"), compostedEur: sum("good-compost"), withoutLunch };
}
