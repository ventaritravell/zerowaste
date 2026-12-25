import { sql } from "drizzle-orm";
import type { Db } from "./client";
import { deliveries, ingredients, restaurants, suppliers, wasteLogs } from "./schema";
import { atWeekTime, shiftWeek } from "@/domain/week";

type SeedIngredient = {
  name: string;
  aliases: string[];
  category: string;
  pricePerKg: number;
  packSizeKg: number;
  supplier: "produce" | "market";
  weeklyKg: number;
  /** relative tendency to be wasted */
  wasteWeight: number;
  unit?: "kg" | "L";
  /** kg per week offset when it isn't the same every week */
  weekly?: Record<number, number>;
  /** extra mid-week deliveries (day 0 = Monday, 8:00): the shop ran out the day before */
  topUp?: { kg: number; days: number[]; weeks: number[] };
  /** split the week's amount over these delivery days instead of one Monday drop */
  deliveryDays?: number[];
  /** what's thrown out has gone off (brown bananas, mouldy avocados) */
  spoils?: boolean;
  /** this share of every week's delivery goes in the bin, whatever the rest of the shop does */
  steadyWaste?: number;
  /** [days after delivery until ripe, days it then stays good in the fridge] */
  ripe: [number, number];
};

const CATALOG: SeedIngredient[] = [
  // The month's story:
  // - bananas: bought too many (few people order banana smoothies), so they go brown in the bin → order less
  // - oat milk: busy on Mondays and Thursdays, runs out, emergency WhatsApp top-ups Tue & Fri → order more
  // - avocados: amount is right, but Thursday's box gets opened before Monday's is finished, so Monday's
  //   go bad → keep the amount, rotate the stock (first in, first out)
  // - other milks: bought right, nothing thrown out
  { name: "Bananas", aliases: ["banana", "platano", "platanos", "plátano", "plátanos"], category: "fruit", pricePerKg: 1.6, packSizeKg: 3, supplier: "produce", weeklyKg: 15, wasteWeight: 0, spoils: true, steadyWaste: 0.3, ripe: [2, 3] },
  { name: "Strawberries", aliases: ["strawberry", "fresa", "fresas", "fresón", "fresones"], category: "fruit", pricePerKg: 5.5, packSizeKg: 2, supplier: "produce", weeklyKg: 10, wasteWeight: 1.8, ripe: [0, 7] },
  { name: "Mango", aliases: ["mangos", "mangoes", "mango slices"], category: "fruit", pricePerKg: 3.8, packSizeKg: 4, supplier: "produce", weeklyKg: 12, wasteWeight: 1.0, ripe: [2, 6] },
  { name: "Pineapple", aliases: ["pineapples", "piña", "pina", "ananas"], category: "fruit", pricePerKg: 1.9, packSizeKg: 6, supplier: "produce", weeklyKg: 12, wasteWeight: 1.0, ripe: [2, 6] },
  { name: "Blueberries", aliases: ["blueberry", "arándanos", "arandanos", "berries"], category: "fruit", pricePerKg: 12.0, packSizeKg: 1, supplier: "produce", weeklyKg: 3, wasteWeight: 0.8, ripe: [0, 10] },
  { name: "Oranges", aliases: ["orange", "naranja", "naranjas", "orange peel"], category: "fruit", pricePerKg: 1.3, packSizeKg: 10, supplier: "produce", weeklyKg: 30, wasteWeight: 0.6, ripe: [0, 12] },
  { name: "Apples", aliases: ["apple", "manzana", "manzanas"], category: "fruit", pricePerKg: 1.8, packSizeKg: 5, supplier: "produce", weeklyKg: 10, wasteWeight: 0.5, ripe: [0, 14] },
  { name: "Avocado", aliases: ["avocados", "aguacate", "aguacates"], category: "fruit", pricePerKg: 5.0, packSizeKg: 3, supplier: "produce", weeklyKg: 6, wasteWeight: 2.2, deliveryDays: [0, 3], spoils: true, ripe: [3, 2] },
  { name: "Spinach", aliases: ["espinacas", "espinaca", "baby spinach", "greens", "leaves"], category: "greens", pricePerKg: 4.0, packSizeKg: 1, supplier: "produce", weeklyKg: 4, wasteWeight: 1.6, ripe: [0, 7] },
  { name: "Whole milk", aliases: ["milk", "leche", "leche entera", "cow milk"], category: "milk", pricePerKg: 1.0, packSizeKg: 6, supplier: "market", weeklyKg: 12, wasteWeight: 0, unit: "L", ripe: [0, 10] },
  {
    name: "Oat milk", aliases: ["oat drink", "leche de avena", "bebida de avena", "avena"], category: "milk", pricePerKg: 1.8, packSizeKg: 6, supplier: "market", weeklyKg: 12,
    wasteWeight: 0, unit: "L", topUp: { kg: 3, days: [1, 4], weeks: [-2, -1, 0] }, ripe: [0, 30],
  },
  { name: "Almond milk", aliases: ["almond drink", "leche de almendras", "bebida de almendras"], category: "milk", pricePerKg: 2.2, packSizeKg: 6, supplier: "market", weeklyKg: 6, wasteWeight: 0, unit: "L", ripe: [0, 30] },
  { name: "Greek yogurt", aliases: ["yogurt", "yoghurt", "yogur", "yogur griego"], category: "dairy", pricePerKg: 4.5, packSizeKg: 2, supplier: "market", weeklyKg: 8, wasteWeight: 0.7, ripe: [0, 14] },
];

/** € waste rate per past week: the kitchen's first week, then two weeks of improvement. */
const PAST_RATES: Record<number, number> = { [-4]: 0.18, [-3]: 0.18, [-2]: 0.12, [-1]: 0.08 };
// deliveries come in whole supplier packs, same every week
const PURCHASE_FACTOR: Record<number, number> = { [-4]: 1.0, [-3]: 1.0, [-2]: 1.0, [-1]: 1.0, [0]: 1.0 };

/** A few throws already this week (Mon–Thu): a smoothie bar bins handfuls, not crates. */
const CURRENT_WEEK_LOGS: Array<{ name: string; kg: number; day: number; hour: number }> = [
  { name: "Strawberries", kg: 0.25, day: 0, hour: 19 },
  { name: "Spinach", kg: 0.12, day: 1, hour: 11 },
  { name: "Avocado", kg: 0.6, day: 3, hour: 20 }, // Monday's box, found brown when Thursday's was opened
  { name: "Mango", kg: 0.3, day: 2, hour: 16 },
  { name: "Greek yogurt", kg: 0.2, day: 2, hour: 19 },
  { name: "Strawberries", kg: 0.18, day: 3, hour: 18 },
];

export const DEMO_SLUG = "verde-smoothies";

const round1 = (n: number) => Math.round(n * 10) / 10;

export async function seed(db: Db, now: Date = new Date()): Promise<void> {
  await db.execute(sql`TRUNCATE restaurants RESTART IDENTITY CASCADE`);

  const [rest] = await db
    .insert(restaurants)
    .values({ slug: DEMO_SLUG, name: "Verde Smoothie Bar", city: "Valencia", targetWasteRate: 0.1 })
    .returning();

  const [produce, market] = await db
    .insert(suppliers)
    .values([
      // no WhatsApp numbers in the demo: the kitchen adds its distributor's real one on the orders page
      { restaurantId: rest.id, name: "Huerta Fresca", email: "pedidos@huertafresca.example" },
      { restaurantId: rest.id, name: "Mercat Central Wholesale", email: "orders@mercatcentral.example" }, // milks & yogurt, like Metro
    ])
    .returning();

  const ing = await db
    .insert(ingredients)
    .values(
      CATALOG.map((c) => ({
        restaurantId: rest.id,
        supplierId: c.supplier === "produce" ? produce.id : market.id,
        name: c.name,
        aliases: c.aliases,
        category: c.category,
        pricePerKg: c.pricePerKg,
        packSizeKg: c.packSizeKg,
        unit: c.unit ?? "kg",
        ripeAfterDays: c.ripe[0],
        keepsDays: c.ripe[1],
      })),
    )
    .returning();
  const byName = new Map(ing.map((i) => [i.name, i]));

  // five weeks, so the 4 rolling weeks the prediction reads are full whatever day it is
  for (const offset of [-4, -3, -2, -1, 0]) {
    const start = shiftWeek(now, offset);
    const deliveredAt = atWeekTime(start, 0, 8);
    if (deliveredAt > now) continue;
    const kgOf = (c: SeedIngredient) => round1((c.weekly?.[offset] ?? c.weeklyKg) * PURCHASE_FACTOR[offset]);
    const rows = CATALOG.flatMap((c) => {
      const ingredientId = byName.get(c.name)!.id;
      const days = c.deliveryDays ?? [0];
      const main = days
        .map((d) => ({ restaurantId: rest.id, ingredientId, kg: round1(kgOf(c) / days.length), deliveredAt: atWeekTime(start, d, 8), source: "seed" as const }))
        .filter((r) => r.deliveredAt <= now);
      const extra = c.topUp?.weeks.includes(offset)
        ? c.topUp.days
            .map((d) => ({ restaurantId: rest.id, ingredientId, kg: c.topUp!.kg, deliveredAt: atWeekTime(start, d, 9), source: "import" as const }))
            .filter((r) => r.deliveredAt <= now)
        : [];
      return [...main, ...extra];
    });
    await db.insert(deliveries).values(rows);

    // over-bought products waste the same share every week (current week: only what's happened so far)
    const steady = CATALOG.filter((c) => c.steadyWaste).flatMap((c) => {
      const i = byName.get(c.name)!;
      return [0.4, 0.35, 0.25].map((share, j) => {
        const kg = round1(kgOf(c) * c.steadyWaste! * share * 100) / 100;
        return {
          restaurantId: rest.id, ingredientId: i.id, label: i.name, kg, cost: kg * i.pricePerKg, confidence: 0.88,
          source: "vision" as const, predictedLabel: i.name, predictedKg: kg, spoiled: c.spoils === true,
          loggedAt: atWeekTime(start, [1, 3, 5][j], 18),
        };
      }).filter((l) => l.loggedAt <= now);
    });
    if (steady.length) await db.insert(wasteLogs).values(steady);

    const rate = PAST_RATES[offset];
    if (rate === undefined) continue;
    // scale per-ingredient weights so the week's € waste rate equals `rate` exactly
    const price = new Map(CATALOG.map((c) => [byName.get(c.name)!.id, c.pricePerKg]));
    const purchasedEur = rows.reduce((t, r) => t + r.kg * price.get(r.ingredientId)!, 0);
    const weightedEur = CATALOG.reduce((t, c) => t + c.wasteWeight * kgOf(c) * c.pricePerKg, 0);
    // the steady waste is already in the bin: the rest of the week's rate comes from the other products
    const steadyEur = CATALOG.filter((c) => c.steadyWaste).reduce((t, c) => t + kgOf(c) * c.steadyWaste! * c.pricePerKg, 0);
    const k = Math.max(0, rate * purchasedEur - steadyEur) / weightedEur;
    const logs = CATALOG.flatMap((c, idx) => {
      const totalKg = k * c.wasteWeight * kgOf(c);
      if (totalKg <= 0) return [];
      // spoiled avocados turn up Thu–Sat, once the second box is open
      const dayOf = (j: number) => (c.deliveryDays ? c.deliveryDays[c.deliveryDays.length - 1] + j : (idx + j * 2) % 7);
      const parts = [0.5, 0.3, 0.2];
      return parts.map((p, j) => {
        const kg = totalKg * p;
        const i = byName.get(c.name)!;
        return {
          restaurantId: rest.id,
          ingredientId: i.id,
          label: i.name,
          kg,
          cost: kg * i.pricePerKg,
          confidence: 0.75 + ((idx * 7 + j * 3) % 20) / 100,
          source: "vision" as const,
          predictedLabel: i.name,
          predictedKg: kg,
          spoiled: c.spoils === true,
          loggedAt: atWeekTime(start, dayOf(j), j === 0 ? 22 : 16),
        };
      });
    });
    // the one milk throw of the month: a forgotten carton past its date
    if (offset === -4) {
      const m = byName.get("Whole milk")!;
      logs.push({ restaurantId: rest.id, ingredientId: m.id, label: m.name, kg: 1, cost: m.pricePerKg, confidence: 0.92, source: "vision" as const, predictedLabel: m.name, predictedKg: 1, spoiled: true, loggedAt: atWeekTime(start, 5, 21) });
    }
    await db.insert(wasteLogs).values(logs);
  }

  const start0 = shiftWeek(now, 0);
  const current = CURRENT_WEEK_LOGS.map((l) => {
    const i = byName.get(l.name)!;
    return {
      restaurantId: rest.id,
      ingredientId: i.id,
      label: i.name,
      kg: l.kg,
      cost: l.kg * i.pricePerKg,
      confidence: 0.86,
      source: "vision" as const,
      predictedLabel: i.name,
      predictedKg: l.kg,
      spoiled: CATALOG.find((c) => c.name === l.name)?.spoils === true,
      loggedAt: atWeekTime(start0, l.day, l.hour),
    };
  }).filter((l) => l.loggedAt <= now);
  if (current.length) await db.insert(wasteLogs).values(current);
  await seedTrim(db, rest.id, now);
  await seedSchool(db, now);
}

/** A smoothie bar's daily trim: thrown even with a perfect order, so it's compost, never waste. */
const DAILY_TRIM: Array<{ label: string; kg: number; hour: number; days?: number[] }> = [
  { label: "Banana peel", kg: 0.6, hour: 11 },
  { label: "Mango pit", kg: 0.3, hour: 13 },
  { label: "Orange peel", kg: 0.4, hour: 16 },
  { label: "Pineapple top", kg: 0.5, hour: 17, days: [1, 3, 5] },
];

/** Five weeks of trim throws, up to `now`, so every rolling week shows the kitchen logging the bin. */
export async function seedTrim(db: Db, restaurantId: number, now: Date): Promise<void> {
  const rows = [-4, -3, -2, -1, 0].flatMap((offset) => {
    const start = shiftWeek(now, offset);
    return [0, 1, 2, 3, 4, 5, 6].flatMap((day) =>
      DAILY_TRIM.filter((t) => !t.days || t.days.includes(day)).map((t, j) => {
        const kg = Math.round(t.kg * (0.8 + ((day * 3 + j * 5 + offset * 7 + 35) % 9) / 20) * 100) / 100;
        // the cook fixed some guesses (a peel read as the whole fruit); fewer each week as fixes pile up
        const corrected = (day * 4 + j) % (8 + offset) === 0;
        return {
          restaurantId, ingredientId: null, label: t.label, kg, cost: 0, confidence: corrected ? 0.62 : 0.9,
          source: "vision" as const,
          predictedLabel: corrected ? t.label.split(" ")[0].toLowerCase() : t.label.toLowerCase(),
          predictedKg: corrected ? Math.round(kg * 2.5 * 100) / 100 : kg,
          corrected, spoiled: false,
          loggedAt: atWeekTime(start, day, t.hour),
        };
      }),
    );
  }).filter((l) => l.loggedAt <= now);
  if (rows.length) await db.insert(wasteLogs).values(rows);
}

export const SCHOOL_SLUG = "sunflower-primary";

/** A primary school kitchen, about 300 lunches a day. Weekly amounts are whole packs. */
const SCHOOL_CATALOG: Array<{
  name: string; aliases: string[]; category: string; pricePerKg: number; packSizeKg: number; weeklyKg: number;
  unit?: "kg" | "L"; wasteWeight: number; ripe: [number, number];
}> = [
  { name: "Bread", aliases: ["pan", "loaf", "bread roll"], category: "bakery", pricePerKg: 2.5, packSizeKg: 5, weeklyKg: 40, wasteWeight: 3, ripe: [0, 3] },
  { name: "Pears", aliases: ["pear", "pera", "peras"], category: "fruit", pricePerKg: 1.9, packSizeKg: 5, weeklyKg: 25, wasteWeight: 1.5, ripe: [2, 5] },
  { name: "Apples", aliases: ["apple", "manzana", "manzanas"], category: "fruit", pricePerKg: 1.8, packSizeKg: 5, weeklyKg: 30, wasteWeight: 1.5, ripe: [0, 14] },
  { name: "Carrots", aliases: ["carrot", "zanahoria", "zanahorias"], category: "veg", pricePerKg: 1.0, packSizeKg: 10, weeklyKg: 20, wasteWeight: 1, ripe: [0, 14] },
  { name: "Potatoes", aliases: ["potato", "patata", "patatas"], category: "veg", pricePerKg: 0.8, packSizeKg: 10, weeklyKg: 40, wasteWeight: 1, ripe: [0, 21] },
  { name: "Tomatoes", aliases: ["tomato", "tomate", "tomates"], category: "veg", pricePerKg: 2.0, packSizeKg: 5, weeklyKg: 15, wasteWeight: 1, ripe: [1, 5] },
  { name: "Lettuce", aliases: ["lechuga", "salad", "ensalada"], category: "greens", pricePerKg: 2.5, packSizeKg: 2, weeklyKg: 8, wasteWeight: 1.5, ripe: [0, 5] },
  { name: "Rice", aliases: ["arroz", "cooked rice"], category: "grain", pricePerKg: 1.6, packSizeKg: 5, weeklyKg: 15, wasteWeight: 2, ripe: [0, 365] },
  { name: "Whole milk", aliases: ["milk", "leche"], category: "milk", pricePerKg: 1.0, packSizeKg: 6, weeklyKg: 60, unit: "L", wasteWeight: 1.5, ripe: [0, 10] },
  { name: "Yogurt", aliases: ["yoghurt", "yogur"], category: "dairy", pricePerKg: 3.0, packSizeKg: 2, weeklyKg: 12, wasteWeight: 1, ripe: [0, 14] },
  { name: "Cheese", aliases: ["queso"], category: "dairy", pricePerKg: 9.0, packSizeKg: 1, weeklyKg: 4, wasteWeight: 0.5, ripe: [0, 21] },
  { name: "Croissants", aliases: ["croissant", "cruasán"], category: "bakery", pricePerKg: 6.0, packSizeKg: 2, weeklyKg: 6, wasteWeight: 1, ripe: [0, 2] },
];

/** After-lunch trim, every school day: never counted as waste. */
const SCHOOL_TRIM = [
  { label: "Apple core", kg: 0.8 },
  { label: "Orange peel", kg: 1.1 },
];

const SCHOOL_WEEKS = 17;

/**
 * Sunflower Primary: about four months of a school kitchen with the bin camera. Its bin starts at
 * ~18 kg of food a week and falls steadily to ~7 kg, so the kids' page has months to compare.
 */
export async function seedSchool(db: Db, now: Date): Promise<number> {
  const [school] = await db
    .insert(restaurants)
    .values({ slug: SCHOOL_SLUG, name: "Sunflower Primary", city: "Valencia", targetWasteRate: 0.1 })
    .returning();
  const [supplier] = await db
    .insert(suppliers)
    .values({ restaurantId: school.id, name: "Escola Fresh Supplies", email: "orders@escolafresh.example" })
    .returning();
  const ing = await db
    .insert(ingredients)
    .values(
      SCHOOL_CATALOG.map((c) => ({
        restaurantId: school.id, supplierId: supplier.id, name: c.name, aliases: c.aliases, category: c.category,
        pricePerKg: c.pricePerKg, packSizeKg: c.packSizeKg, unit: c.unit ?? "kg", ripeAfterDays: c.ripe[0], keepsDays: c.ripe[1],
      })),
    )
    .returning();
  const totalWeight = SCHOOL_CATALOG.reduce((n, c) => n + c.wasteWeight, 0);

  for (let k = 0; k < SCHOOL_WEEKS; k++) {
    const offset = k - (SCHOOL_WEEKS - 1);
    const start = shiftWeek(now, offset);
    const dels = ing
      .map((i, idx) => ({ restaurantId: school.id, ingredientId: i.id, kg: SCHOOL_CATALOG[idx].weeklyKg, deliveredAt: atWeekTime(start, 0, 8), source: "seed" as const }))
      .filter((d) => d.deliveredAt <= now);
    if (dels.length) await db.insert(deliveries).values(dels);

    // the week's food in the bin falls in a straight line from 18 kg to 7 kg
    const weekKg = 18 - (11 * k) / (SCHOOL_WEEKS - 1);
    const logs = ing.map((i, idx) => {
      const c = SCHOOL_CATALOG[idx];
      const kg = Math.round(((weekKg * c.wasteWeight) / totalWeight) * 100) / 100;
      return {
        restaurantId: school.id, ingredientId: i.id, label: i.name, kg, cost: kg * i.pricePerKg, confidence: 0.85,
        source: "vision" as const, predictedLabel: i.name, predictedKg: kg, spoiled: false,
        loggedAt: atWeekTime(start, idx % 5, 14),
      };
    });
    const trim = [0, 1, 2, 3, 4].flatMap((day) =>
      SCHOOL_TRIM.map((t) => ({
        restaurantId: school.id, ingredientId: null, label: t.label, kg: t.kg, cost: 0, confidence: 0.9,
        source: "vision" as const, predictedLabel: t.label.toLowerCase(), predictedKg: t.kg, spoiled: false,
        loggedAt: atWeekTime(start, day, 15),
      })),
    );
    const rows = [...logs, ...trim].filter((l) => l.loggedAt <= now);
    if (rows.length) await db.insert(wasteLogs).values(rows);
  }
  return school.id;
}
