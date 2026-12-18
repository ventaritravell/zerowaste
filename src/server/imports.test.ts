import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { createMemoryDb, type Db } from "@/db/client";
import { seed } from "@/db/seed";
import { deliveries, ingredients, suppliers } from "@/db/schema";
import { GeminiVision, parseOrderLines } from "@/vision/gemini";
import { VisionUnavailableError, type OrderReader, type OrderSource, type ReadOrderLine } from "@/vision/types";
import { readOrdersHandler, saveImportHandler, supplierPhoneHandler } from "./imports";

const NOW = new Date("2026-12-18T12:00:00+01:00");
const env = process.env as Record<string, string | undefined>;
const saved = { pass: env.KITCHEN_PASSCODE };
afterEach(() => {
  env.KITCHEN_PASSCODE = saved.pass;
});

const post = (body: unknown) =>
  new Request("http://x/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

const reader = (lines: ReadOrderLine[], seen: OrderSource[] = []): OrderReader => ({
  async readOrders(source) {
    seen.push(source);
    return lines;
  },
});

const CHAT = `04/12/2026, 09:12 - Verde Smoothie Bar: Buenos días! Para el lunes: 3 cajas de plátanos y 12 L de leche
04/12/2026, 09:30 - Huerta Fresca: Perfecto 👍`;

describe("parseOrderLines", () => {
  it("keeps well-formed lines and drops the rest", () => {
    const text = JSON.stringify({
      lines: [
        { date: "2026-12-04", item: "plátanos", quantity: 15, unit: "kg", price_per_unit: 1.5, category: "produce" },
        { date: "2026-12-04", item: "leche", quantity: 12, unit: "L", price_per_unit: null, category: "dairy" },
        { date: "04/12/2026", item: "bad date", quantity: 1, unit: "kg", price_per_unit: null, category: "x" },
        { date: "2026-12-04", item: "zero", quantity: 0, unit: "kg", price_per_unit: null, category: "x" },
        { date: "2026-12-04", item: "boxes", quantity: 2, unit: "boxes", price_per_unit: null, category: "x" },
      ],
    });
    expect(parseOrderLines(text).map((l) => l.item)).toEqual(["plátanos", "leche"]);
    expect(parseOrderLines("not json")).toEqual([]);
  });
});

describe("GeminiVision.readOrders", () => {
  it("sends a chat as text and a ticket as a file, with today's date for the year", async () => {
    const parts: unknown[] = [];
    const v = new GeminiVision("k", ["m"], async () => ({
      models: {
        generateContent: async (req: { contents: Array<{ parts: unknown[] }> }) => {
          parts.push(req.contents[0].parts);
          return { text: '{"lines":[]}' };
        },
      },
    }) as never);
    await v.readOrders({ text: CHAT }, ["Bananas"], NOW);
    await v.readOrders({ file: { mimeType: "application/pdf", data: "JVBERi0=" } }, ["Bananas"], NOW);
    expect(JSON.stringify(parts[0])).toContain("plátanos");
    expect(JSON.stringify(parts[0])).toContain("2026-12-18");
    expect(JSON.stringify(parts[1])).toContain("application/pdf");
  });
});

describe("importing past orders", () => {
  let db: Db;
  let produceId: number;
  beforeEach(async () => {
    env.KITCHEN_PASSCODE = "";
    db = await createMemoryDb();
    await seed(db, NOW);
    produceId = (await db.select().from(suppliers).where(eq(suppliers.name, "Huerta Fresca")))[0].id;
  });

  it("reads a WhatsApp chat into order lines matched to the kitchen's products, writing nothing", async () => {
    const seen: OrderSource[] = [];
    const before = await db.$count(deliveries);
    const res = await readOrdersHandler(post({ text: CHAT }), {
      db,
      now: NOW,
      reader: reader(
        [
          { date: "2026-12-07", item: "plátanos", quantity: 15, unit: "kg", price_per_unit: null, category: "produce" },
          { date: "2026-12-07", item: "coconut water", quantity: 6, unit: "L", price_per_unit: 1.9, category: "dairy" },
          { date: "2027-02-01", item: "future", quantity: 1, unit: "kg", price_per_unit: null, category: "x" },
        ],
        seen,
      ),
    });
    expect(res.status).toBe(200);
    const { lines } = await res.json();
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ name: "Bananas", kg: 15, unit: "kg", isNew: false });
    expect(lines[1]).toMatchObject({ name: "Coconut water", kg: 6, unit: "L", isNew: true, ingredientId: null });
    expect(seen[0]).toEqual({ text: CHAT });
    expect(await db.$count(deliveries)).toBe(before);
  });

  it("accepts a ticket photo or PDF and refuses other files", async () => {
    const ok = await readOrdersHandler(post({ file: "data:application/pdf;base64,JVBERi0xLjQ=" }), { db, now: NOW, reader: reader([]) });
    expect(ok.status).toBe(200);
    const bad = await readOrdersHandler(post({ file: "data:text/html;base64,PGh0bWw+" }), { db, now: NOW, reader: reader([]) });
    expect(bad.status).toBe(400);
  });

  it("says when the AI can't be reached", async () => {
    const down: OrderReader = {
      async readOrders() {
        throw new VisionUnavailableError("down");
      },
    };
    expect((await readOrdersHandler(post({ text: CHAT }), { db, now: NOW, reader: down })).status).toBe(503);
  });

  it("saves the checked lines as deliveries and adds products the kitchen didn't have yet", async () => {
    const res = await saveImportHandler(
      post({
        supplierId: produceId,
        lines: [
          { date: "2026-12-07", name: "Bananas", kg: 15, unit: "kg", ingredientId: null, pricePerUnit: null, category: "produce" },
          { date: "2026-12-07", name: "Coconut water", kg: 6, unit: "L", ingredientId: null, pricePerUnit: 1.9, category: "dairy" },
        ],
      }),
      { db, now: NOW },
    );
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ saved: 2, added: ["Coconut water"] });
    const [oat] = await db.select().from(ingredients).where(eq(ingredients.name, "Coconut water"));
    expect(oat).toMatchObject({ unit: "L", pricePerKg: 1.9, supplierId: produceId });
    const imported = await db.select().from(deliveries).where(eq(deliveries.ingredientId, oat.id));
    expect(imported).toEqual([expect.objectContaining({ kg: 6, source: "import" })]);
    const bananas = await db
      .select()
      .from(deliveries)
      .innerJoin(ingredients, eq(ingredients.id, deliveries.ingredientId))
      .where(and(eq(ingredients.name, "Bananas"), eq(deliveries.source, "import")));
    expect(bananas.some((b) => b.deliveries.deliveredAt.toISOString().startsWith("2026-12-07"))).toBe(true);
  });

  it("refuses a supplier from another restaurant or a product id that isn't the kitchen's", async () => {
    const line = { date: "2026-12-07", name: "X", kg: 1, unit: "kg", ingredientId: 99999, pricePerUnit: null, category: "x" };
    expect((await saveImportHandler(post({ supplierId: 99999, lines: [] }), { db, now: NOW })).status).toBe(400);
    expect((await saveImportHandler(post({ supplierId: produceId, lines: [line] }), { db, now: NOW })).status).toBe(400);
  });

  it("is closed without the kitchen passcode", async () => {
    env.KITCHEN_PASSCODE = "secret";
    expect((await readOrdersHandler(post({ text: CHAT }), { db, now: NOW, reader: reader([]) })).status).toBe(401);
    expect((await saveImportHandler(post({ supplierId: produceId, lines: [] }), { db, now: NOW })).status).toBe(401);
    expect((await supplierPhoneHandler(post({ phone: "+34600123456" }), produceId, { db })).status).toBe(401);
  });

  it("saves the distributor's WhatsApp number", async () => {
    expect((await supplierPhoneHandler(post({ phone: "+34 600 12 34 56" }), produceId, { db })).status).toBe(200);
    expect((await db.select().from(suppliers).where(eq(suppliers.id, produceId)))[0].phone).toBe("+34600123456");
    expect((await supplierPhoneHandler(post({ phone: "call me" }), produceId, { db })).status).toBe(400);
  });
});
