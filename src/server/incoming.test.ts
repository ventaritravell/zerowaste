import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { createMemoryDb, type Db } from "@/db/client";
import { seed } from "@/db/seed";
import { deliveries, ingredients, restaurants, suppliers, whatsappMessages } from "@/db/schema";
import { saveLines } from "./imports";
import { adjustIncomingHandler, getIncomingOrders } from "./incoming";

const NOW = new Date("2026-12-19T12:00:00+01:00");
let db: Db;
beforeEach(async () => {
  delete (process.env as Record<string, string | undefined>).KITCHEN_PASSCODE;
  db = await createMemoryDb();
  await seed(db, NOW);
});

async function supplierSends(lines: Array<{ name: string; kg: number }>, date = "2026-12-20") {
  const [rest] = await db.select().from(restaurants);
  const [sup] = await db.select().from(suppliers).where(eq(suppliers.name, "Huerta Fresca"));
  const ings = await db.select().from(ingredients).where(eq(ingredients.restaurantId, rest.id));
  const chat = lines.map((l) => ({ date, name: l.name, kg: l.kg, unit: "kg" as const, ingredientId: ings.find((i) => i.name === l.name)!.id, isNew: false, pricePerUnit: null, category: "fruit" }));
  await db.insert(whatsappMessages).values({ restaurantId: rest.id, channel: "telegram", waId: "tg-1", direction: "in", phone: "tg:1", supplierId: sup.id, body: "mañana", at: NOW, lines: chat, status: "saved" });
  await saveLines(db, rest.id, sup, chat);
  return { rest, sup, ings };
}

describe("a supplier's upcoming order from Telegram", () => {
  it("is found with what they sent, and adjusting it books the new amounts", async () => {
    const { rest, sup, ings } = await supplierSends([{ name: "Bananas", kg: 12 }, { name: "Apples", kg: 10 }]);
    const first = (await getIncomingOrders(db, rest.id, NOW))[sup.id];
    expect(first.date).toBe("2026-12-20");
    expect(first.lines.map((l) => [l.name, l.theirKg, l.nowKg])).toEqual([["Bananas", 12, 12], ["Apples", 10, 10]]);

    const banana = ings.find((i) => i.name === "Bananas")!.id;
    const req = new Request("http://x", { method: "POST", body: JSON.stringify({ supplierId: sup.id, lines: [{ ingredientId: banana, kg: 8.5 }] }) });
    expect(await (await adjustIncomingHandler(req, { db, now: NOW })).json()).toEqual({ updated: 1 });

    const after = (await getIncomingOrders(db, rest.id, NOW))[sup.id];
    expect(after.lines.find((l) => l.name === "Bananas")).toMatchObject({ theirKg: 12, nowKg: 8.5 });
    const rows = await db.select().from(deliveries).where(and(eq(deliveries.ingredientId, banana), eq(deliveries.source, "import")));
    expect(rows.map((r) => r.kg)).toEqual([8.5]);
  });

  it("ignores orders for days already past", async () => {
    const { rest, sup } = await supplierSends([{ name: "Bananas", kg: 12 }], "2026-12-18");
    expect((await getIncomingOrders(db, rest.id, NOW))[sup.id]).toBeUndefined();
  });
});
