import { describe, expect, it } from "vitest";
import { createMemoryDb } from "./client";
import { seed } from "./seed";
import { getBinWeeks, getRestaurant, getWeekSummary, getForecast } from "./queries";
import { wasteLogs } from "./schema";
import { shiftWeek } from "@/domain/week";
import { cameraAccuracy, loggingGap } from "@/domain/binStats";

describe("bin weeks on the demo kitchen", () => {
  it("has four weeks of logs and deliveries, an honest camera record, and no logging gap", async () => {
    const now = new Date("2026-12-17T12:00:00+01:00");
    const db = await createMemoryDb();
    await seed(db, now);
    const rid = (await getRestaurant(db, "verde-smoothies"))!.id;
    const weeks = await getBinWeeks(db, rid, now);
    expect(weeks).toHaveLength(4);
    expect(weeks[0].throws).toBeGreaterThan(0);
    expect(weeks[0].deliveredKg).toBeGreaterThan(0);
    expect(weeks[0].compostKg).toBeGreaterThan(0);
    expect(cameraAccuracy(weeks).cameraThrows).toBeGreaterThan(0);
    expect(loggingGap(weeks).flagged).toBe(false);
  });

  it("never flags the demo kitchen, whatever day of the week it's reseeded", async () => {
    for (let d = 0; d < 7; d++) {
      const now = new Date(Date.UTC(2026, 11, 14 + d, 9));
      const db = await createMemoryDb();
      await seed(db, now);
      const rid = (await getRestaurant(db, "verde-smoothies"))!.id;
      expect(loggingGap(await getBinWeeks(db, rid, now)).flagged, now.toISOString()).toBe(false);
    }
  });

  it("trim never counts as waste or changes the order", async () => {
    const now = new Date("2026-12-17T12:00:00+01:00");
    const db = await createMemoryDb();
    await seed(db, now);
    const rid = (await getRestaurant(db, "verde-smoothies"))!.id;
    const before = await getWeekSummary(db, rid, shiftWeek(now, 0), now);
    const forecastBefore = await getForecast(db, rid, now);
    await db.insert(wasteLogs).values({ restaurantId: rid, ingredientId: null, label: "Avocado pit", kg: 3, cost: 0, source: "vision", loggedAt: now });
    const after = await getWeekSummary(db, rid, shiftWeek(now, 0), now);
    expect(after.wastedKg).toBeCloseTo(before.wastedKg);
    expect(after.rate).toBeCloseTo(before.rate!);
    expect(await getForecast(db, rid, now)).toEqual(forecastBefore);
    expect((await getBinWeeks(db, rid, now))[0].trimKg).toBeGreaterThan(3);
  });
});
