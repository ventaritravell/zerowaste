import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { createMemoryDb, type Db } from "@/db/client";
import { seed } from "@/db/seed";
import { orders } from "@/db/schema";
import { getRecentLogs, getRestaurant, getWeekSeries } from "@/db/queries";
import { isAuthorized, passToken } from "@/lib/auth";
import { acceptOrderHandler, generateOrdersHandler, loginHandler } from "./writes";
import { cronReseedHandler } from "./cron";

const env = process.env as Record<string, string | undefined>;
const saved = { ...env };
afterEach(() => {
  for (const k of ["KITCHEN_PASSCODE", "NODE_ENV", "CRON_SECRET"]) env[k] = saved[k];
});

async function req(body: unknown, auth = true) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (auth) headers.cookie = `zwk_pass=${await passToken("demo")}`;
  return new Request("http://x/api", { method: "POST", body: JSON.stringify(body), headers });
}

describe("current-week rate (review I1)", () => {
  it("a quiet Monday morning reflects the last 7 days, not 0%", async () => {
    const monday = new Date("2026-12-14T09:00:00+01:00"); // delivery landed at 08:00, nothing binned yet
    const db = await createMemoryDb();
    await seed(db, monday);
    const rid = (await getRestaurant(db, "verde-smoothies"))!.id;
    const s = await getWeekSeries(db, rid, 1, monday);
    expect(s[0].rate!).toBeGreaterThan(0.05);
  });
});

describe("demo reseed cron (review C1)", () => {
  const get = (auth?: string) => new Request("http://x/api/cron/reseed", { headers: auth ? { authorization: auth } : {} });

  it("is closed without CRON_SECRET or with the wrong bearer", async () => {
    const db = await createMemoryDb();
    env.CRON_SECRET = "";
    expect((await cronReseedHandler(get("Bearer x"), { db, now: new Date() })).status).toBe(401);
    env.CRON_SECRET = "s3cret";
    expect((await cronReseedHandler(get("Bearer nope"), { db, now: new Date() })).status).toBe(401);
  });

  it("rolls the demo data forward to now", async () => {
    const db = await createMemoryDb();
    await seed(db, new Date("2026-12-01T12:00:00+01:00"));
    env.CRON_SECRET = "s3cret";
    const now = new Date("2026-12-22T10:00:00+01:00");
    const res = await cronReseedHandler(get("Bearer s3cret"), { db, now });
    expect(res.status).toBe(200);
    const rid = (await getRestaurant(db, "verde-smoothies"))!.id;
    const [cur] = await getWeekSeries(db, rid, 1, now);
    expect(cur.purchasedCost).toBeGreaterThan(0);
    expect(cur.rate!).toBeLessThan(0.1);
  });
});

describe("one accepted order per supplier per week (review I2)", () => {
  const NOW = new Date("2026-12-17T12:00:00+01:00");
  let db: Db;
  let rid: number;
  beforeEach(async () => {
    env.KITCHEN_PASSCODE = "demo";
    db = await createMemoryDb();
    await seed(db, NOW);
    rid = (await getRestaurant(db, "verde-smoothies"))!.id;
  });

  it("regenerating after an accept drafts nothing new for that supplier", async () => {
    const first = (await (await generateOrdersHandler(await req({}), { db, now: NOW })).json()).orders;
    const accepted = first[0];
    expect((await acceptOrderHandler(await req({}), accepted.id, { db, now: NOW })).status).toBe(200);
    const second = (await (await generateOrdersHandler(await req({}), { db, now: NOW })).json()).orders;
    expect(second.some((o: { supplierId: number }) => o.supplierId === accepted.supplierId)).toBe(false);
  });

  it("refuses a second accepted order for the same supplier and week", async () => {
    const [a] = (await (await generateOrdersHandler(await req({}), { db, now: NOW })).json()).orders;
    await acceptOrderHandler(await req({}), a.id, { db, now: NOW });
    const [dup] = await db
      .insert(orders)
      .values({ restaurantId: rid, supplierId: a.supplierId, weekStart: new Date(a.weekStart), lines: a.lines, status: "draft" })
      .returning();
    expect((await acceptOrderHandler(await req({}), dup.id, { db, now: NOW })).status).toBe(409);
    const acc = await db
      .select()
      .from(orders)
      .where(and(eq(orders.supplierId, a.supplierId), eq(orders.status, "accepted")));
    expect(acc).toHaveLength(1);
  });
});

describe("passcode in production (review I3)", () => {
  it("fails closed when KITCHEN_PASSCODE is missing in production", async () => {
    env.NODE_ENV = "production";
    env.KITCHEN_PASSCODE = "";
    expect(await isAuthorized(await req({}, false))).toBe(false);
    expect((await loginHandler(await req({ passcode: "" }, false))).status).toBe(503);
  });
});

describe("dashboard payload (review I4)", () => {
  it("recent logs carry no thumbnails", async () => {
    const db = await createMemoryDb();
    const now = new Date("2026-12-17T12:00:00+01:00");
    await seed(db, now);
    const rid = (await getRestaurant(db, "verde-smoothies"))!.id;
    const [log] = await getRecentLogs(db, rid, 1);
    expect(log).not.toHaveProperty("thumbnail");
  });
});
