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
import { paceFactor } from "@/domain/metrics";

const NOW = new Date("2026-12-17T12:00:00+01:00");

describe("paceFactor", () => {
  it("is the elapsed share of the week, at least one day", () => {
    const start = new Date("2026-12-13T23:00:00Z");
    const end = new Date("2026-12-20T23:00:00Z");
    expect(paceFactor(start, end, new Date("2026-12-17T11:00:00Z"))).toBeCloseTo(3.5 / 7);
    expect(paceFactor(start, end, new Date("2026-12-14T00:00:00Z"))).toBeCloseTo(1 / 7);
    expect(paceFactor(start, end, new Date("2026-12-25T00:00:00Z"))).toBe(1);
  });
});

describe("queries", () => {
  let db: Db;
  let rid: number;
  beforeAll(async () => {
    db = await createMemoryDb();
    await seed(db, NOW);
    rid = (await getRestaurant(db, "casa-verde"))!.id;
  });

  it("returns one row per ingredient for the current week", async () => {
    const rows = await getIngredientWeeks(db, rid, shiftWeek(NOW, 0));
    expect(rows).toHaveLength(12);
    expect(rows.every((r) => r.purchasedKg > 0)).toBe(true);
  });

  it("weekly series improves 18% → 11% → under 10% pace", async () => {
    const s = await getWeekSeries(db, rid, 3, NOW);
    expect(s).toHaveLength(3);
    expect(s[0].rate!).toBeCloseTo(0.18, 2);
    expect(s[1].rate!).toBeCloseTo(0.11, 2);
    expect(s[2].rate!).toBeGreaterThan(0.04);
    expect(s[2].rate!).toBeLessThan(0.1);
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

  it("unknown restaurant is null", async () => {
    expect(await getRestaurant(db, "nope")).toBeNull();
  });
});
