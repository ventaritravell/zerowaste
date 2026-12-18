import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { createMemoryDb, type Db } from "@/db/client";
import { seed } from "@/db/seed";
import { deliveries, ingredients, suppliers, whatsappMessages } from "@/db/schema";
import { VisionUnavailableError, type OrderReader, type OrderSource, type ReadOrderLine } from "@/vision/types";
import {
  inboxHandler,
  messageActionHandler,
  receiveWebhookHandler,
  sendHandler,
  verifyWebhookHandler,
  type WhatsappConfig,
} from "./whatsapp";

const NOW = new Date("2026-12-18T12:00:00+01:00");
const env = process.env as Record<string, string | undefined>;
const savedPass = env.KITCHEN_PASSCODE;
afterEach(() => {
  env.KITCHEN_PASSCODE = savedPass;
});

const CFG: WhatsappConfig = { token: "tok", phoneNumberId: "1234", appSecret: "shh", verifyToken: "smoothie", apiVersion: "v23.0" };
const DISTRIBUTOR = "34600111222";

const reader = (lines: ReadOrderLine[], seen: OrderSource[] = []): OrderReader => ({
  async readOrders(source) {
    seen.push(source);
    return lines;
  },
});

/** A Meta webhook body carrying one text message. */
const metaBody = (id: string, text: string, from = DISTRIBUTOR) =>
  JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: "1234" },
              messages: [{ id, from, timestamp: String(NOW.getTime() / 1000), type: "text", text: { body: text } }],
            },
          },
        ],
      },
    ],
  });

const signed = (body: string, secret = CFG.appSecret) =>
  new Request("http://x/api/whatsapp/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "x-hub-signature-256": "sha256=" + createHmac("sha256", secret).update(body).digest("hex") },
    body,
  });

const json = (body: unknown, method = "POST") =>
  new Request("http://x/api", { method, headers: { "content-type": "application/json" }, body: method === "GET" ? undefined : JSON.stringify(body) });

/** Runs the deferred reading straight away so tests can see its result. */
async function receive(db: Db, req: Request, r: OrderReader) {
  const jobs: Array<() => Promise<void>> = [];
  const res = await receiveWebhookHandler(req, { db, reader: r, now: NOW, cfg: CFG, defer: (job) => jobs.push(job) });
  for (const job of jobs) await job();
  return res;
}

const BANANAS: ReadOrderLine = { date: "2026-12-21", item: "plátanos", quantity: 18, unit: "kg", price_per_unit: null, category: "fruit" };
const OAT: ReadOrderLine = { date: "2026-12-21", item: "leche de avena", quantity: 18, unit: "L", price_per_unit: null, category: "milk" };

describe("webhook verification", () => {
  it("answers Meta's challenge only with the right verify word", async () => {
    const url = (token: string) => `http://x/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=42`;
    const ok = await verifyWebhookHandler(new Request(url("smoothie")), CFG);
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("42");
    expect((await verifyWebhookHandler(new Request(url("guess")), CFG)).status).toBe(403);
    expect((await verifyWebhookHandler(new Request(url("")), { ...CFG, verifyToken: "" })).status).toBe(403);
  });
});

describe("receiving distributor messages", () => {
  let db: Db;
  beforeEach(async () => {
    db = await createMemoryDb();
    await seed(db, NOW);
    await db.update(suppliers).set({ phone: "+" + DISTRIBUTOR }).where(eq(suppliers.name, "Huerta Fresca"));
  });

  it("refuses a message without Meta's signature and stores nothing", async () => {
    const body = metaBody("wamid.1", "3 cajas de plátanos");
    expect((await receive(db, signed(body, "wrong"), reader([BANANAS]))).status).toBe(401);
    const unsigned = new Request("http://x", { method: "POST", body });
    expect((await receive(db, unsigned, reader([BANANAS]))).status).toBe(401);
    expect(await db.$count(whatsappMessages)).toBe(0);
  });

  it("reads an order out of the message and links it to the distributor by phone", async () => {
    const seen: OrderSource[] = [];
    const res = await receive(db, signed(metaBody("wamid.1", "Mañana os llevo 3 cajas de plátanos y 18 L de avena")), reader([BANANAS, OAT], seen));
    expect(res.status).toBe(200);
    expect(seen[0]).toEqual({ text: expect.stringContaining("3 cajas de plátanos") });
    const [m] = await db.select().from(whatsappMessages);
    const [huerta] = await db.select().from(suppliers).where(eq(suppliers.name, "Huerta Fresca"));
    expect(m).toMatchObject({ direction: "in", phone: DISTRIBUTOR, supplierId: huerta.id, status: "pending" });
    expect(m.lines.map((l) => [l.name, l.kg, l.unit, l.isNew])).toEqual([
      ["Bananas", 18, "kg", false],
      ["Oat milk", 18, "L", false],
    ]);
  });

  it("stores a retried message once", async () => {
    const body = metaBody("wamid.1", "3 cajas de plátanos");
    await receive(db, signed(body), reader([BANANAS]));
    expect((await receive(db, signed(body), reader([BANANAS]))).status).toBe(200);
    expect(await db.$count(whatsappMessages)).toBe(1);
  });

  it("keeps a chatty message with no order as plain chat", async () => {
    await receive(db, signed(metaBody("wamid.2", "Buenos días! Todo bien?")), reader([]));
    const [m] = await db.select().from(whatsappMessages);
    expect(m.status).toBe("nothing");
  });

  it("keeps the message when the AI is down, so it can be read again", async () => {
    const down: OrderReader = {
      async readOrders() {
        throw new VisionUnavailableError("busy");
      },
    };
    await receive(db, signed(metaBody("wamid.3", "3 cajas de plátanos")), down);
    const [m] = await db.select().from(whatsappMessages);
    expect(m.status).toBe("failed");
  });

  it("ignores delivery receipts", async () => {
    const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { statuses: [{ id: "wamid.9", status: "read" }] } }] }] });
    expect((await receive(db, signed(body), reader([BANANAS]))).status).toBe(200);
    expect(await db.$count(whatsappMessages)).toBe(0);
  });
});

describe("the WhatsApp box on the orders page", () => {
  let db: Db;
  let messageId: number;
  let huertaId: number;
  beforeEach(async () => {
    db = await createMemoryDb();
    await seed(db, NOW);
    env.KITCHEN_PASSCODE = "";
    await receive(db, signed(metaBody("wamid.1", "3 cajas de plátanos y 18 L de avena")), reader([BANANAS, OAT]));
    messageId = (await db.select().from(whatsappMessages))[0].id;
    huertaId = (await db.select().from(suppliers).where(eq(suppliers.name, "Huerta Fresca")))[0].id;
  });

  it("lists the chat, oldest first", async () => {
    const res = await inboxHandler(json(null, "GET"), { db });
    const { messages } = await res.json();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ id: messageId, status: "pending", body: expect.stringContaining("plátanos") });
  });

  it("needs the passcode", async () => {
    env.KITCHEN_PASSCODE = "secret";
    expect((await inboxHandler(json(null, "GET"), { db })).status).toBe(401);
    expect((await messageActionHandler(json({ action: "dismiss" }), messageId, { db })).status).toBe(401);
  });

  it("saves the order as past deliveries in one tap", async () => {
    const before = await db.$count(deliveries, eq(deliveries.source, "import"));
    const res = await messageActionHandler(json({ action: "save", supplierId: huertaId }), messageId, { db });
    expect(res.status).toBe(200);
    expect(await db.$count(deliveries, eq(deliveries.source, "import"))).toBe(before + 2);
    const [banana] = await db.select().from(ingredients).where(eq(ingredients.name, "Bananas"));
    const rows = await db.select().from(deliveries).where(and(eq(deliveries.ingredientId, banana.id), eq(deliveries.source, "import")));
    expect(rows.map((r) => r.kg)).toEqual([18]);
    expect((await db.select().from(whatsappMessages))[0].status).toBe("saved");
    // saving twice doesn't double the order
    expect((await messageActionHandler(json({ action: "save", supplierId: huertaId }), messageId, { db })).status).toBe(409);
  });

  it("dismisses a message that wasn't really an order", async () => {
    expect((await messageActionHandler(json({ action: "dismiss" }), messageId, { db })).status).toBe(200);
    expect((await db.select().from(whatsappMessages))[0].status).toBe("dismissed");
  });
});

describe("sending the order on WhatsApp", () => {
  let db: Db;
  let huertaId: number;
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fakeFetch = (reply: { status: number; body: unknown }) =>
    (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    }) as unknown as typeof fetch;

  beforeEach(async () => {
    calls.length = 0;
    db = await createMemoryDb();
    await seed(db, NOW);
    env.KITCHEN_PASSCODE = "";
    huertaId = (await db.select().from(suppliers).where(eq(suppliers.name, "Huerta Fresca")))[0].id;
  });

  it("sends through the shop's number to the number that last wrote in, and logs it in the chat", async () => {
    await receive(db, signed(metaBody("wamid.1", "Hola!")), reader([]));
    const res = await sendHandler(json({ supplierId: huertaId, text: "Pedido lunes: Bananas 12 kg" }), {
      db,
      now: NOW,
      cfg: CFG,
      fetch: fakeFetch({ status: 200, body: { messages: [{ id: "wamid.out1" }] } }),
    });
    expect(res.status).toBe(200);
    expect(calls[0].url).toBe("https://graph.facebook.com/v23.0/1234/messages");
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe("Bearer tok");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      messaging_product: "whatsapp",
      to: DISTRIBUTOR,
      type: "text",
      text: { body: "Pedido lunes: Bananas 12 kg" },
    });
    const out = (await db.select().from(whatsappMessages).where(eq(whatsappMessages.direction, "out")))[0];
    expect(out).toMatchObject({ waId: "wamid.out1", status: "sent", phone: DISTRIBUTOR });
  });

  it("prefers the distributor's saved number", async () => {
    await db.update(suppliers).set({ phone: "+34 699 000 111" }).where(eq(suppliers.id, huertaId));
    await sendHandler(json({ supplierId: huertaId, text: "Pedido" }), { db, now: NOW, cfg: CFG, fetch: fakeFetch({ status: 200, body: { messages: [{ id: "w" }] } }) });
    expect(JSON.parse(String(calls[0].init.body)).to).toBe("34699000111");
  });

  it("explains Meta's 24-hour rule instead of failing silently", async () => {
    await receive(db, signed(metaBody("wamid.1", "Hola!")), reader([]));
    const res = await sendHandler(json({ supplierId: huertaId, text: "Pedido" }), {
      db,
      now: NOW,
      cfg: CFG,
      fetch: fakeFetch({ status: 400, body: { error: { code: 131047, message: "Re-engagement message" } } }),
    });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("outside_24h");
  });

  it("says when WhatsApp isn't set up, or there's nobody to send to", async () => {
    const noCfg = await sendHandler(json({ supplierId: huertaId, text: "x" }), { db, now: NOW, cfg: { ...CFG, token: "" }, fetch: fakeFetch({ status: 200, body: {} }) });
    expect(noCfg.status).toBe(503);
    const nobody = await sendHandler(json({ supplierId: huertaId, text: "x" }), { db, now: NOW, cfg: CFG, fetch: fakeFetch({ status: 200, body: {} }) });
    expect(nobody.status).toBe(400);
    expect((await nobody.json()).error).toBe("no_number");
    expect(calls).toHaveLength(0);
  });
});
