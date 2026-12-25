import { beforeAll, describe, expect, it } from "vitest";
import { createMemoryDb, type Db } from "./client";
import { seed } from "./seed";
import {
  getBaselineRate,
  getIngredientWeeks,
  getKgAvoided,
  getRecentLogs,
  getRestaurant,
  getWeekSeries,
} from "./queries";
import { shiftWeek } from "@/domain/week";

const NOW = new Date("2026-12-17T12:00:00+01:00");

describe("queries", () => {
  let db: Db;
  let rid: number;
  beforeAll(async () => {
    db = await createMemoryDb();
    await seed(db, NOW);
    rid = (await getRestaurant(db, "verde-smoothies"))!.id;
  });

  it("returns one row per ingredient for the current week", async () => {
    const rows = await getIngredientWeeks(db, rid, shiftWeek(NOW, 0));
    expect(rows).toHaveLength(13);
    expect(rows.every((r) => r.purchasedKg > 0)).toBe(true);
  });

  it("weekly series improves 18% → 12% → 8% → under 10% over the last 7 days", async () => {
    const s = await getWeekSeries(db, rid, 4, NOW);
    expect(s).toHaveLength(4);
    expect(s[0].rate!).toBeCloseTo(0.18, 2);
    expect(s[1].rate!).toBeCloseTo(0.12, 2);
    expect(s[2].rate!).toBeCloseTo(0.08, 2);
    expect(s[3].rate!).toBeGreaterThan(0.04);
    expect(s[3].rate!).toBeLessThan(0.1);
  });

  it("baseline is the first week's rate", async () => {
    expect(await getBaselineRate(db, rid)).toBeCloseTo(0.18, 2);
  });

  it("no kg avoided before any order is accepted", async () => {
    expect(await getKgAvoided(db, rid)).toBe(0);
  });

  it("recent logs are newest first", async () => {
    const logs = await getRecentLogs(db, rid, 5);
    expect(logs).toHaveLength(5);
    expect(logs[0].loggedAt.getTime()).toBeGreaterThanOrEqual(logs[1].loggedAt.getTime());
  });

  it("recent logs can be limited to those since a moment (today's bin)", async () => {
    const all = await getRecentLogs(db, rid, 500);
    const since = all[Math.min(3, all.length - 1)].loggedAt;
    const logs = await getRecentLogs(db, rid, 500, since);
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.length).toBeLessThan(all.length);
    expect(logs.every((l) => l.loggedAt.getTime() >= since.getTime())).toBe(true);
  });

  it("unknown restaurant is null", async () => {
    expect(await getRestaurant(db, "nope")).toBeNull();
  });
});

describe("getMonthSeries", () => {
  it("counts one kitchen's bin by month, without trim or older logs", async () => {
    const { restaurants, wasteLogs } = await import("./schema");
    const { getMonthSeries } = await import("./queries");
    const db = await createMemoryDb();
    const [a, b] = await db
      .insert(restaurants)
      .values([{ slug: "a", name: "A", city: "X" }, { slug: "b", name: "B", city: "X" }])
      .returning();
    const log = (restaurantId: number, at: string, kg: number, label: string) => ({
      restaurantId, label, kg, cost: 0, source: "manual" as const, loggedAt: new Date(at),
    });
    await db.insert(wasteLogs).values([
      log(a.id, "2026-11-05T12:00:00+01:00", 3, "Bread"),
      log(a.id, "2026-11-06T12:00:00+01:00", 2, "Mango pit"),
      log(a.id, "2026-12-03T12:00:00+01:00", 1.5, "Pears"),
      log(a.id, "2026-07-03T12:00:00+02:00", 8, "Pears"),
      log(b.id, "2026-11-05T12:00:00+01:00", 7, "Bread"),
    ]);
    const s = await getMonthSeries(db, a.id, 3, NOW);
    expect(s.map((m) => m.kg)).toEqual([0, 3, 1.5]);
    expect(s[2].isCurrent).toBe(true);
  });
});

describe("getFirstLogAt", () => {
  it("finds a kitchen's first bin log, or null", async () => {
    const { restaurants, wasteLogs } = await import("./schema");
    const { getFirstLogAt } = await import("./queries");
    const db = await createMemoryDb();
    const [a, b] = await db
      .insert(restaurants)
      .values([{ slug: "a", name: "A", city: "X" }, { slug: "b", name: "B", city: "X" }])
      .returning();
    await db.insert(wasteLogs).values([
      { restaurantId: a.id, label: "Bread", kg: 1, cost: 0, source: "manual", loggedAt: new Date("2026-10-20T12:00:00+02:00") },
      { restaurantId: a.id, label: "Bread", kg: 1, cost: 0, source: "manual", loggedAt: new Date("2026-11-20T12:00:00+01:00") },
    ]);
    expect(await getFirstLogAt(db, a.id)).toEqual(new Date("2026-10-20T12:00:00+02:00"));
    expect(await getFirstLogAt(db, b.id)).toBeNull();
  });
});
