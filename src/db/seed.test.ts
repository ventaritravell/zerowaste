import { describe, expect, it } from "vitest";
import { and, gte, lt, sql } from "drizzle-orm";
import { createMemoryDb } from "./client";
import { seed } from "./seed";
import { deliveries, ingredients, restaurants, wasteLogs } from "./schema";
import { weekRange } from "@/domain/week";

const NOW = new Date("2026-12-17T12:00:00+01:00");

async function weekRate(db: Awaited<ReturnType<typeof createMemoryDb>>, offset: number) {
  const { start } = weekRange(NOW);
  const s = new Date(start.getTime() + offset * 7 * 86400000);
  const e = new Date(s.getTime() + 7 * 86400000);
  const [w] = await db
    .select({ v: sql<number>`coalesce(sum(${wasteLogs.cost}),0)` })
    .from(wasteLogs)
    .where(and(gte(wasteLogs.loggedAt, s), lt(wasteLogs.loggedAt, e)));
  const [p] = await db
    .select({ v: sql<number>`coalesce(sum(${deliveries.kg} * ${ingredients.pricePerKg}),0)` })
    .from(deliveries)
    .innerJoin(ingredients, sql`${ingredients.id} = ${deliveries.ingredientId}`)
    .where(and(gte(deliveries.deliveredAt, s), lt(deliveries.deliveredAt, e)));
  return { wasted: Number(w.v), purchased: Number(p.v) };
}

describe("seed", () => {
  it("creates the smoothie bar with 4 weeks of deliveries and improving waste", async () => {
    const db = await createMemoryDb();
    await seed(db, NOW);

    expect(await db.$count(restaurants)).toBe(1);
    expect(await db.$count(ingredients)).toBe(13);
    const [shop] = await db.select().from(restaurants);
    expect(shop).toMatchObject({ slug: "verde-smoothies", name: "Verde Smoothie Bar" });
    const milks = await db.select().from(ingredients).where(sql`${ingredients.name} like '%milk'`);
    expect(milks.map((m) => m.unit)).toEqual(["L", "L", "L"]);

    for (const offset of [-3, -2, -1, 0]) {
      const r = await weekRate(db, offset);
      expect(r.purchased).toBeGreaterThan(0);
    }
    const rates = await Promise.all([-3, -2, -1].map(async (o) => {
      const r = await weekRate(db, o);
      return r.wasted / r.purchased;
    }));
    expect(rates[0]).toBeCloseTo(0.18, 2);
    expect(rates[1]).toBeCloseTo(0.12, 2);
    expect(rates[2]).toBeCloseTo(0.08, 2);
  });

  it("delivers whole supplier packs, so orders never round above last week", async () => {
    const db = await createMemoryDb();
    await seed(db, NOW);
    // the weekly orders; emergency top-ups are a few cartons, not packs
    const rows = await db
      .select({ kg: deliveries.kg, pack: ingredients.packSizeKg })
      .from(deliveries)
      .innerJoin(ingredients, sql`${ingredients.id} = ${deliveries.ingredientId}`)
      .where(sql`${deliveries.source} = 'seed'`);
    for (const r of rows) expect(Math.abs(r.kg / r.pack - Math.round(r.kg / r.pack))).toBeLessThan(1e-9);
  });

  it("is idempotent", async () => {
    const db = await createMemoryDb();
    await seed(db, NOW);
    const before = [await db.$count(ingredients), await db.$count(deliveries), await db.$count(wasteLogs)];
    await seed(db, NOW);
    const after = [await db.$count(ingredients), await db.$count(deliveries), await db.$count(wasteLogs)];
    expect(after).toEqual(before);
  });
});
