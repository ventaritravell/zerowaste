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
  it("creates Casa Verde with 3 weeks of deliveries and improving waste", async () => {
    const db = await createMemoryDb();
    await seed(db, NOW);

    expect(await db.$count(restaurants)).toBe(1);
    expect(await db.$count(ingredients)).toBe(12);

    for (const offset of [-2, -1, 0]) {
      const r = await weekRate(db, offset);
      expect(r.purchased).toBeGreaterThan(0);
    }
    const w2 = await weekRate(db, -2);
    const w1 = await weekRate(db, -1);
    expect(w2.wasted / w2.purchased).toBeGreaterThan(0.15);
    expect(w2.wasted / w2.purchased).toBeLessThan(0.21);
    expect(w1.wasted / w1.purchased).toBeGreaterThan(0.09);
    expect(w1.wasted / w1.purchased).toBeLessThan(0.13);
  });

  it("delivers whole supplier packs, so orders never round above last week", async () => {
    const db = await createMemoryDb();
    await seed(db, NOW);
    const rows = await db
      .select({ kg: deliveries.kg, pack: ingredients.packSizeKg })
      .from(deliveries)
      .innerJoin(ingredients, sql`${ingredients.id} = ${deliveries.ingredientId}`);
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
