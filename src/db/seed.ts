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
  { name: "Tomatoes", aliases: ["tomato", "tomate", "tomates"], category: "produce", pricePerKg: 2.4, packSizeKg: 5, supplier: "produce", weeklyKg: 40, wasteWeight: 1.3 },
  { name: "Lettuce", aliases: ["lechuga", "lettuces", "salad leaves", "salad"], category: "produce", pricePerKg: 2.0, packSizeKg: 2, supplier: "produce", weeklyKg: 16, wasteWeight: 1.6 },
  { name: "Onions", aliases: ["onion", "cebolla", "cebollas"], category: "produce", pricePerKg: 1.2, packSizeKg: 5, supplier: "produce", weeklyKg: 25, wasteWeight: 0.5 },
  { name: "Peppers", aliases: ["pepper", "bell pepper", "pimiento", "pimientos"], category: "produce", pricePerKg: 3.1, packSizeKg: 2, supplier: "produce", weeklyKg: 12, wasteWeight: 1.0 },
  { name: "Potatoes", aliases: ["potato", "patata", "patatas", "fries"], category: "produce", pricePerKg: 0.9, packSizeKg: 10, supplier: "produce", weeklyKg: 50, wasteWeight: 0.4 },
  { name: "Lemons", aliases: ["lemon", "limon", "limones", "citrus"], category: "produce", pricePerKg: 2.2, packSizeKg: 2, supplier: "produce", weeklyKg: 8, wasteWeight: 0.8 },
  { name: "Bread", aliases: ["baguette", "pan", "bread roll", "loaf"], category: "bakery", pricePerKg: 3.0, packSizeKg: 1, supplier: "market", weeklyKg: 20, wasteWeight: 1.5 },
  { name: "Rice", aliases: ["arroz", "cooked rice", "paella rice"], category: "dry goods", pricePerKg: 1.8, packSizeKg: 5, supplier: "market", weeklyKg: 20, wasteWeight: 0.3 },
  { name: "Chicken", aliases: ["pollo", "chicken breast", "poultry"], category: "meat", pricePerKg: 6.5, packSizeKg: 2, supplier: "market", weeklyKg: 18, wasteWeight: 0.8 },
  { name: "Hake", aliases: ["merluza", "fish", "white fish"], category: "fish", pricePerKg: 12.0, packSizeKg: 1, supplier: "market", weeklyKg: 8, wasteWeight: 0.9 },
  { name: "Mussels", aliases: ["mussel", "mejillones", "shellfish"], category: "seafood", pricePerKg: 4.5, packSizeKg: 2, supplier: "market", weeklyKg: 10, wasteWeight: 1.2 },
  { name: "Cream", aliases: ["nata", "dairy cream", "single cream"], category: "dairy", pricePerKg: 4.2, packSizeKg: 1, supplier: "market", weeklyKg: 6, wasteWeight: 1.0 },
  // The monthly-prediction story: bananas keep ending up in the bin, milk keeps running out.
  { name: "Bananas", aliases: ["banana", "platano", "platanos", "plátano", "plátanos"], category: "produce", pricePerKg: 1.6, packSizeKg: 3, supplier: "produce", weeklyKg: 15, wasteWeight: 3.0 },
  {
    name: "Milk", aliases: ["leche", "whole milk", "leche entera"], category: "dairy", pricePerKg: 1.0, packSizeKg: 6, supplier: "market", weeklyKg: 12,
    wasteWeight: 0.1, unit: "L", weekly: { [-3]: 12, [-2]: 12, [-1]: 18, [0]: 18 }, topUp: { kg: 6, weeks: [-3, -2, -1] },
  },
];

/** € waste rate per past week: the kitchen's first week, then two weeks of improvement. */
const PAST_RATES: Record<number, number> = { [-3]: 0.18, [-2]: 0.12, [-1]: 0.08 };
// deliveries come in whole supplier packs, same every week
const PURCHASE_FACTOR: Record<number, number> = { [-3]: 1.0, [-2]: 1.0, [-1]: 1.0, [0]: 1.0 };

/** A few logs already thrown away this week (Mon–Wed). */
const CURRENT_WEEK_LOGS: Array<{ name: string; kg: number; day: number; hour: number }> = [
  { name: "Lettuce", kg: 0.6, day: 0, hour: 22 },
  { name: "Bread", kg: 0.8, day: 1, hour: 16 },
  { name: "Tomatoes", kg: 1.1, day: 1, hour: 22 },
  { name: "Mussels", kg: 0.4, day: 2, hour: 23 },
  { name: "Chicken", kg: 0.8, day: 2, hour: 16 },
  { name: "Hake", kg: 0.4, day: 0, hour: 23 },
  { name: "Peppers", kg: 0.6, day: 1, hour: 23 },
  { name: "Lettuce", kg: 0.5, day: 2, hour: 22 },
  { name: "Bananas", kg: 1.2, day: 1, hour: 17 },
  { name: "Bananas", kg: 0.9, day: 3, hour: 16 },
];

const round1 = (n: number) => Math.round(n * 10) / 10;

export async function seed(db: Db, now: Date = new Date()): Promise<void> {
  await db.execute(sql`TRUNCATE restaurants RESTART IDENTITY CASCADE`);

  const [rest] = await db
    .insert(restaurants)
    .values({ slug: "casa-verde", name: "Casa Verde", city: "Valencia", targetWasteRate: 0.1 })
    .returning();

  const [produce, market] = await db
    .insert(suppliers)
    .values([
      // no WhatsApp numbers in the demo: the kitchen adds its distributor's real one on the orders page
      { restaurantId: rest.id, name: "Huerta Fresca", email: "pedidos@huertafresca.example" },
      { restaurantId: rest.id, name: "Mercat Central Wholesale", email: "orders@mercatcentral.example" },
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
