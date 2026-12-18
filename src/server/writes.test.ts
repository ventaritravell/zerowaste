import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createMemoryDb, type Db } from "@/db/client";
import { seed } from "@/db/seed";
import { deliveries, wasteLogs } from "@/db/schema";
import { getKgAvoided, getRestaurant } from "@/db/queries";
import { passToken, isAuthorized } from "@/lib/auth";
import { shiftWeek } from "@/domain/week";
import {
  acceptOrderHandler,
  correctWasteHandler,
  deliveryHandler,
  generateOrdersHandler,
  loginHandler,
  manualWasteHandler,
} from "./writes";

const NOW = new Date("2026-12-17T12:00:00+01:00");

async function req(body: unknown, auth = true, method = "POST") {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (auth) headers.cookie = `zwk_pass=${await passToken("demo")}`;
  return new Request("http://x/api", { method, body: JSON.stringify(body), headers });
}

describe("auth", () => {
  const prev = process.env.KITCHEN_PASSCODE;
  beforeEach(() => {
    process.env.KITCHEN_PASSCODE = "demo";
  });
  afterEach(() => {
    process.env.KITCHEN_PASSCODE = prev;
  });

  it("accepts the right cookie and rejects others", async () => {
    expect(await isAuthorized(await req({}))).toBe(true);
    expect(await isAuthorized(await req({}, false))).toBe(false);
  });

  it("login sets the cookie only for the right passcode", async () => {
    const ok = await loginHandler(await req({ passcode: "demo" }, false));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie")).toContain("zwk_pass=");
    expect((await loginHandler(await req({ passcode: "nope" }, false))).status).toBe(401);
  });
});

describe("write handlers", () => {
  let db: Db;
  let rid: number;
  beforeEach(async () => {
    process.env.KITCHEN_PASSCODE = "demo";
    db = await createMemoryDb();
    await seed(db, NOW);
    rid = (await getRestaurant(db, "verde-smoothies"))!.id;
  });

  it("rejects writes without the passcode cookie", async () => {
    const res = await manualWasteHandler(await req({ ingredientId: 1, kg: 1 }, false), { db, now: NOW });
    expect(res.status).toBe(401);
  });

  it("logs manual waste with catalog cost", async () => {
    const res = await manualWasteHandler(await req({ ingredientId: 1, kg: 2 }), { db, now: NOW });
    expect(res.status).toBe(201);
    const { id } = await res.json();
    const [row] = await db.select().from(wasteLogs).where(eq(wasteLogs.id, id));
    expect(row.source).toBe("manual");
    expect(row.cost).toBeGreaterThan(0);
  });

  it("corrections keep the original prediction", async () => {
    const [log] = await db.select().from(wasteLogs).limit(1);
    const res = await correctWasteHandler(await req({ ingredientId: 2, kg: 0.3 }, true, "PATCH"), log.id, { db, now: NOW });
    expect(res.status).toBe(200);
    const [row] = await db.select().from(wasteLogs).where(eq(wasteLogs.id, log.id));
    expect(row.corrected).toBe(true);
    expect(row.predictedLabel).toBe(log.predictedLabel);
    expect(row.kg).toBe(0.3);
    expect(row.ingredientId).toBe(2);
  });

  it("records a delivery", async () => {
    const res = await deliveryHandler(await req({ ingredientId: 1, kg: 5 }), { db, now: NOW });
    expect(res.status).toBe(201);
  });

  it("generates orders, accepts one into next week's deliveries, and counts kg avoided", async () => {
    const gen = await generateOrdersHandler(await req({}), { db, now: NOW });
    expect(gen.status).toBe(200);
    const { orders } = await gen.json();
    expect(orders).toHaveLength(2);
    const order = orders.find((o: { lines: { savedKg: number }[] }) => o.lines.some((l) => l.savedKg > 0));
    expect(order).toBeTruthy();

    const before = await db.$count(deliveries);
    const acc = await acceptOrderHandler(await req({}), order.id, { db, now: NOW });
    expect(acc.status).toBe(200);
    expect(await db.$count(deliveries)).toBe(before + order.lines.length);
    const next = shiftWeek(NOW, 1);
    const [d] = await db.select().from(deliveries).where(eq(deliveries.source, "order")).limit(1);
    expect(d.deliveredAt.getTime()).toBeGreaterThanOrEqual(next.getTime());
    expect(await getKgAvoided(db, rid)).toBeGreaterThan(0);

    const again = await acceptOrderHandler(await req({}), order.id, { db, now: NOW });
    expect(again.status).toBe(409);
  });
});
