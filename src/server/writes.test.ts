import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createMemoryDb, type Db } from "@/db/client";
import { seed } from "@/db/seed";
import { deliveries, wasteLogs } from "@/db/schema";
import { getKgAvoided, getRestaurant } from "@/db/queries";
import { isAuthorized } from "@/lib/auth";
import { shiftWeek } from "@/domain/week";
import {
  acceptOrderHandler,
  correctWasteHandler,
  deliveryHandler,
  generateOrdersHandler,
  manualWasteHandler,
} from "./writes";

const NOW = new Date("2026-12-17T12:00:00+01:00");

async function req(body: unknown, method = "POST") {
  return new Request("http://x/api", { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });
}

describe("no sign-in", () => {
  const env = process.env as Record<string, string | undefined>;
  const prev = { pass: env.KITCHEN_PASSCODE, node: env.NODE_ENV };
  afterEach(() => {
    env.KITCHEN_PASSCODE = prev.pass;
    env.NODE_ENV = prev.node;
  });

  it("anyone can open the kitchen and log waste, even in production with a passcode set", async () => {
    env.KITCHEN_PASSCODE = "demo";
    env.NODE_ENV = "production";
    expect(await isAuthorized(await req({}))).toBe(true);
    const db = await createMemoryDb();
    await seed(db, NOW);
    expect((await manualWasteHandler(await req({ ingredientId: 1, kg: 1 }), { db, now: NOW })).status).toBe(201);
  });
});

describe("write handlers", () => {
  let db: Db;
  let rid: number;
  beforeEach(async () => {
    db = await createMemoryDb();
    await seed(db, NOW);
    rid = (await getRestaurant(db, "verde-smoothies"))!.id;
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
    const res = await correctWasteHandler(await req({ ingredientId: 2, kg: 0.3 }, "PATCH"), log.id, { db, now: NOW });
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
