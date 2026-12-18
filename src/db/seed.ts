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
  /** extra mid-week (Wednesday) deliveries: the kitchen ran out */
  topUp?: { kg: number; weeks: number[] };
};

const CATALOG: SeedIngredient[] = [
  // The monthly-prediction story: bananas keep ending up in the bin, oat milk keeps running out.
  { name: "Bananas", aliases: ["banana", "platano", "platanos", "plátano", "plátanos"], category: "fruit", pricePerKg: 1.6, packSizeKg: 3, supplier: "produce", weeklyKg: 15, wasteWeight: 4.0 },
  { name: "Strawberries", aliases: ["strawberry", "fresa", "fresas", "fresón", "fresones"], category: "fruit", pricePerKg: 5.5, packSizeKg: 2, supplier: "produce", weeklyKg: 10, wasteWeight: 1.8 },
  { name: "Mango", aliases: ["mangos", "mangoes", "mango slices"], category: "fruit", pricePerKg: 3.8, packSizeKg: 4, supplier: "produce", weeklyKg: 12, wasteWeight: 1.0 },
  { name: "Pineapple", aliases: ["pineapples", "piña", "pina", "ananas"], category: "fruit", pricePerKg: 1.9, packSizeKg: 6, supplier: "produce", weeklyKg: 12, wasteWeight: 1.0 },
  { name: "Blueberries", aliases: ["blueberry", "arándanos", "arandanos", "berries"], category: "fruit", pricePerKg: 12.0, packSizeKg: 1, supplier: "produce", weeklyKg: 3, wasteWeight: 0.8 },
  { name: "Oranges", aliases: ["orange", "naranja", "naranjas", "orange peel"], category: "fruit", pricePerKg: 1.3, packSizeKg: 10, supplier: "produce", weeklyKg: 30, wasteWeight: 0.6 },
  { name: "Apples", aliases: ["apple", "manzana", "manzanas"], category: "fruit", pricePerKg: 1.8, packSizeKg: 5, supplier: "produce", weeklyKg: 10, wasteWeight: 0.5 },
  { name: "Avocado", aliases: ["avocados", "aguacate", "aguacates"], category: "fruit", pricePerKg: 5.0, packSizeKg: 2, supplier: "produce", weeklyKg: 6, wasteWeight: 1.4 },
  { name: "Spinach", aliases: ["espinacas", "espinaca", "baby spinach", "greens", "leaves"], category: "greens", pricePerKg: 4.0, packSizeKg: 1, supplier: "produce", weeklyKg: 4, wasteWeight: 1.6 },
  { name: "Whole milk", aliases: ["milk", "leche", "leche entera", "cow milk"], category: "milk", pricePerKg: 1.0, packSizeKg: 6, supplier: "market", weeklyKg: 12, wasteWeight: 0.3, unit: "L" },
  {
    name: "Oat milk", aliases: ["oat drink", "leche de avena", "bebida de avena", "avena"], category: "milk", pricePerKg: 1.8, packSizeKg: 6, supplier: "market", weeklyKg: 12,
    wasteWeight: 0.1, unit: "L", weekly: { [-3]: 12, [-2]: 12, [-1]: 18, [0]: 18 }, topUp: { kg: 6, weeks: [-3, -2, -1] },
  },
  { name: "Almond milk", aliases: ["almond drink", "leche de almendras", "bebida de almendras"], category: "milk", pricePerKg: 2.2, packSizeKg: 6, supplier: "market", weeklyKg: 6, wasteWeight: 0.5, unit: "L" },
  { name: "Greek yogurt", aliases: ["yogurt", "yoghurt", "yogur", "yogur griego"], category: "dairy", pricePerKg: 4.5, packSizeKg: 2, supplier: "market", weeklyKg: 8, wasteWeight: 0.7 },
];

/** € waste rate per past week: the kitchen's first week, then two weeks of improvement. */
const PAST_RATES: Record<number, number> = { [-3]: 0.18, [-2]: 0.12, [-1]: 0.08 };
// deliveries come in whole supplier packs, same every week
const PURCHASE_FACTOR: Record<number, number> = { [-3]: 1.0, [-2]: 1.0, [-1]: 1.0, [0]: 1.0 };

/** A few throws already this week (Mon–Thu): a smoothie bar bins handfuls, not crates. */
const CURRENT_WEEK_LOGS: Array<{ name: string; kg: number; day: number; hour: number }> = [
  { name: "Bananas", kg: 0.36, day: 0, hour: 18 },
  { name: "Strawberries", kg: 0.25, day: 0, hour: 19 },
  { name: "Spinach", kg: 0.12, day: 1, hour: 11 },
  { name: "Avocado", kg: 0.4, day: 1, hour: 17 },
  { name: "Whole milk", kg: 0.5, day: 1, hour: 19 },
  { name: "Bananas", kg: 0.6, day: 1, hour: 18 },
  { name: "Mango", kg: 0.3, day: 2, hour: 16 },
  { name: "Greek yogurt", kg: 0.2, day: 2, hour: 19 },
  { name: "Bananas", kg: 0.48, day: 3, hour: 17 },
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
      { restaurantId: rest.id, name: "Mercat Central Wholesale", email: "orders@mercatcentral.example" }, // milks & yogurt, like Makro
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
      })),
    )
    .returning();
  const byName = new Map(ing.map((i) => [i.name, i]));

  for (const offset of [-3, -2, -1, 0]) {
    const start = shiftWeek(now, offset);
    const deliveredAt = atWeekTime(start, 0, 8);
    if (deliveredAt > now) continue;
    const kgOf = (c: SeedIngredient) => round1((c.weekly?.[offset] ?? c.weeklyKg) * PURCHASE_FACTOR[offset]);
    const topUpAt = atWeekTime(start, 2, 9);
    const rows = CATALOG.flatMap((c) => {
      const ingredientId = byName.get(c.name)!.id;
      const main = { restaurantId: rest.id, ingredientId, kg: kgOf(c), deliveredAt, source: "seed" as const };
      const extra = c.topUp?.weeks.includes(offset) && topUpAt <= now
        ? [{ restaurantId: rest.id, ingredientId, kg: c.topUp.kg, deliveredAt: topUpAt, source: "import" as const }]
        : [];
      return [main, ...extra];
    });
    await db.insert(deliveries).values(rows);

    const rate = PAST_RATES[offset];
    if (rate === undefined) continue;
    // scale per-ingredient weights so the week's € waste rate equals `rate` exactly
    const price = new Map(CATALOG.map((c) => [byName.get(c.name)!.id, c.pricePerKg]));
    const purchasedEur = rows.reduce((t, r) => t + r.kg * price.get(r.ingredientId)!, 0);
    const weightedEur = CATALOG.reduce((t, c) => t + c.wasteWeight * kgOf(c) * c.pricePerKg, 0);
    const k = (rate * purchasedEur) / weightedEur;
    const logs = CATALOG.flatMap((c, idx) => {
      const totalKg = k * c.wasteWeight * kgOf(c);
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
          loggedAt: atWeekTime(start, (idx + j * 2) % 7, j === 0 ? 22 : 16),
        };
      });
    });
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
      loggedAt: atWeekTime(start0, l.day, l.hour),
    };
  }).filter((l) => l.loggedAt <= now);
  if (current.length) await db.insert(wasteLogs).values(current);
}
