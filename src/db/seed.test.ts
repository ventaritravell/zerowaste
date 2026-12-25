import { describe, expect, it } from "vitest";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { createMemoryDb } from "./client";
import { SCHOOL_SLUG, seed } from "./seed";
import { getFirstLogAt, getMonthSeries, getRestaurant } from "./queries";
import { currentRestaurant } from "@/server/restaurant";
import { monthHeadline } from "@/domain/monthStats";
import { isScrap } from "@/vision/match";
import { deliveries, ingredients, restaurants, wasteLogs } from "./schema";
import { weekRange } from "@/domain/week";

const NOW = new Date("2026-12-17T12:00:00+01:00");

async function weekRate(db: Awaited<ReturnType<typeof createMemoryDb>>, offset: number) {
  const shop = (await getRestaurant(db, "verde-smoothies"))!;
  const { start } = weekRange(NOW);
  const s = new Date(start.getTime() + offset * 7 * 86400000);
  const e = new Date(s.getTime() + 7 * 86400000);
  const [w] = await db
    .select({ v: sql<number>`coalesce(sum(${wasteLogs.cost}),0)` })
    .from(wasteLogs)
    .where(and(eq(wasteLogs.restaurantId, shop.id), gte(wasteLogs.loggedAt, s), lt(wasteLogs.loggedAt, e)));
  const [p] = await db
    .select({ v: sql<number>`coalesce(sum(${deliveries.kg} * ${ingredients.pricePerKg}),0)` })
    .from(deliveries)
    .innerJoin(ingredients, sql`${ingredients.id} = ${deliveries.ingredientId}`)
    .where(and(eq(deliveries.restaurantId, shop.id), gte(deliveries.deliveredAt, s), lt(deliveries.deliveredAt, e)));
  return { wasted: Number(w.v), purchased: Number(p.v) };
}

describe("seed", () => {
  it("creates the smoothie bar with 4 weeks of deliveries and improving waste", async () => {
    const db = await createMemoryDb();
    await seed(db, NOW);

    expect(await db.$count(restaurants)).toBe(2);
    const [shop] = await db.select().from(restaurants).orderBy(restaurants.id);
    expect(await db.$count(ingredients, eq(ingredients.restaurantId, shop.id))).toBe(13);
    expect(shop).toMatchObject({ slug: "verde-smoothies", name: "Verde Smoothie Bar" });
    const milks = await db.select().from(ingredients).where(and(eq(ingredients.restaurantId, shop.id), sql`${ingredients.name} like '%milk'`));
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

  it("adds Sunflower Primary, a demo school whose bin shrinks month by month", async () => {
    const db = await createMemoryDb();
    await seed(db, NOW);
    const school = (await getRestaurant(db, SCHOOL_SLUG))!;
    expect(school).toMatchObject({ name: "Sunflower Primary" });
    const months = await getMonthSeries(db, school.id, 4, NOW);
    expect(months.every((m) => m.kg > 0)).toBe(true);
    const [a, b, c] = months.map((m) => m.kg);
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(c);
    expect(monthHeadline(months, await getFirstLogAt(db, school.id)).kind).toBe("cut");
  });

  it("still opens the smoothie bar by default", async () => {
    const db = await createMemoryDb();
    await seed(db, NOW);
    expect((await currentRestaurant(db))!.slug).toBe("verde-smoothies");
  });

  it("logs the school's trim as trim", async () => {
    const db = await createMemoryDb();
    await seed(db, NOW);
    const school = (await getRestaurant(db, SCHOOL_SLUG))!;
    const trim = await db
      .select({ label: wasteLogs.label })
      .from(wasteLogs)
      .where(and(eq(wasteLogs.restaurantId, school.id), sql`${wasteLogs.ingredientId} is null`));
    expect(trim.length).toBeGreaterThan(0);
    expect(trim.every((t) => isScrap(t.label))).toBe(true);
  });
});
