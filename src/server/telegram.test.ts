import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createMemoryDb, type Db } from "@/db/client";
import { seed } from "@/db/seed";
import { deliveries, suppliers, telegramBots, telegramChats, whatsappMessages } from "@/db/schema";
import type { OrderReader } from "@/vision/types";
import { pullTelegramUpdates, supplierLinks, telegramConnectHandler, telegramSendHandler, telegramState, telegramWebhookHandler } from "./telegram";

const NOW = new Date("2026-12-18T12:00:00+01:00");
const env = process.env as Record<string, string | undefined>;
const savedPass = env.KITCHEN_PASSCODE;
afterEach(() => {
  env.KITCHEN_PASSCODE = savedPass;
});
const ENV = { ZWK_SECRET_KEY: "test-secret-key-for-bot-tokens-123" };
const SLUG = "verde-smoothies";
const TOKEN = "123456789:" + "A".repeat(35);
const reader: OrderReader = { readOrders: async () => [] };

/** A fake Telegram: answers each method, and records what was called. */
function fakeTelegram(answers: Record<string, unknown> = {}) {
  const calls: Array<{ method: string; body: Record<string, unknown> }> = [];
  const f = (async (url: string, init?: RequestInit) => {
    const method = String(url).split("/").pop()!;
    calls.push({ method, body: JSON.parse(String(init?.body ?? "{}")) });
    const a = answers[method] ?? { ok: true, result: method === "getMe" ? { username: "verde_orders_bot", is_bot: true } : { message_id: 77 } };
    return new Response(JSON.stringify(a), { status: (a as { ok: boolean }).ok ? 200 : 400 });
  }) as unknown as typeof fetch;
  return { f, calls };
}

const post = (body: unknown) => new Request("http://x/api", { method: "POST", body: JSON.stringify(body) });
const hook = (secret: string, message: unknown) =>
  new Request("http://x/api/telegram/webhook", { method: "POST", headers: { "x-telegram-bot-api-secret-token": secret }, body: JSON.stringify({ update_id: 1, message }) });

let db: Db;
beforeEach(async () => {
  delete env.KITCHEN_PASSCODE;
  db = await createMemoryDb();
  await seed(db, NOW);
});

async function connect(f: typeof fetch) {
  return telegramConnectHandler(post({ action: "connect", token: TOKEN }), { db, siteUrl: "https://zw.example", env: ENV, slug: SLUG, fetch: f });
}

describe("Telegram orders", () => {
  it("connects the bot: checks the token, sets the webhook, stores the token locked", async () => {
    const t = fakeTelegram();
    const view = await (await connect(t.f)).json();
    expect(view).toMatchObject({ state: "connected", botUsername: "verde_orders_bot", webhookOk: true });
    const hookCall = t.calls.find((c) => c.method === "setWebhook")!;
    expect(hookCall.body.url).toBe("https://zw.example/api/telegram/webhook");
    const [row] = await db.select().from(telegramBots);
    expect(row.tokenEnc).not.toContain("123456789");
    expect(hookCall.body.secret_token).toBe(row.webhookSecret);
  });

  it("refuses a token Telegram doesn't know, and a token that isn't shaped like one", async () => {
    const t = fakeTelegram({ getMe: { ok: false, error_code: 401 } });
    expect(await (await connect(t.f)).json()).toEqual({ error: "bad_token" });
    const shape = await telegramConnectHandler(post({ action: "connect", token: "hello" }), { db, siteUrl: "x", env: ENV, slug: SLUG });
    expect(shape.status).toBe(400);
    expect(await telegramState(db, SLUG)).toBe("not_started");
  });

  it("remembers skipping", async () => {
    await telegramConnectHandler(post({ action: "skip" }), { db, siteUrl: "x", env: ENV, slug: SLUG });
    expect(await telegramState(db, SLUG)).toBe("skipped");
  });

  it("links a supplier when they tap Start on their link, then sends them the order", async () => {
    const t = fakeTelegram();
    await connect(t.f);
    const [bot] = await db.select().from(telegramBots);
    const links = await supplierLinks(db, SLUG);
    const huerta = links.find((l) => l.name === "Huerta Fresca")!;
    expect(huerta).toMatchObject({ linked: false });
    const code = new URL(huerta.link!).searchParams.get("start");

    const send0 = await telegramSendHandler(post({ supplierId: huerta.id, text: "Pedido" }), { db, now: NOW, env: ENV, slug: SLUG, fetch: t.f });
    expect(await send0.json()).toEqual({ error: "not_linked" });

    const res = await telegramWebhookHandler(hook(bot.webhookSecret!, { message_id: 1, chat: { id: 555 }, from: { first_name: "Marta" }, text: `/start ${code}` }), {
      db, reader, now: NOW, env: ENV, fetch: t.f, defer: () => {},
    });
    expect(res.status).toBe(200);
    expect((await supplierLinks(db, SLUG)).find((l) => l.name === "Huerta Fresca")).toMatchObject({ linked: true, who: "Marta" });
    expect(t.calls.at(-1)).toMatchObject({ method: "sendMessage", body: { chat_id: "555" } });

    const send = await telegramSendHandler(post({ supplierId: huerta.id, text: "Pedido lunes" }), { db, now: NOW, env: ENV, slug: SLUG, fetch: t.f });
    expect(await send.json()).toEqual({ sent: true, to: "Marta" });
    expect(t.calls.at(-1)).toMatchObject({ method: "sendMessage", body: { chat_id: "555", text: "Pedido lunes" } });
    const out = await db.select().from(whatsappMessages).where(eq(whatsappMessages.direction, "out"));
    expect(out[0]).toMatchObject({ channel: "telegram", supplierId: huerta.id });
  });

  it("stores a linked supplier's message and has the order read", async () => {
    const t = fakeTelegram();
    await connect(t.f);
    const [bot] = await db.select().from(telegramBots);
    const [sup] = await db.select().from(suppliers).where(eq(suppliers.name, "Huerta Fresca"));
    await db.insert(telegramChats).values({ restaurantSlug: SLUG, supplierName: sup.name, chatId: "555" });
    const jobs: Array<() => Promise<void>> = [];
    await telegramWebhookHandler(hook(bot.webhookSecret!, { message_id: 9, chat: { id: 555 }, text: "Lunes: 10 kg plátanos" }), {
      db, reader, now: NOW, env: ENV, fetch: t.f, defer: (j) => jobs.push(j),
    });
    const [m] = await db.select().from(whatsappMessages);
    expect(m).toMatchObject({ channel: "telegram", direction: "in", supplierId: sup.id, body: "Lunes: 10 kg plátanos" });
    expect(jobs).toHaveLength(1);
  });

  it("ignores calls without the bot's secret, and a wrong link code links nobody", async () => {
    const t = fakeTelegram();
    await connect(t.f);
    const [bot] = await db.select().from(telegramBots);
    const bad = await telegramWebhookHandler(hook("nope", { message_id: 1, chat: { id: 1 }, text: "hi" }), { db, reader, now: NOW, env: ENV, defer: () => {} });
    expect(bad.status).toBe(401);
    await telegramWebhookHandler(hook(bot.webhookSecret!, { message_id: 2, chat: { id: 9 }, text: "/start sGuessedCode" }), { db, reader, now: NOW, env: ENV, fetch: t.f, defer: () => {} });
    expect(await db.select().from(telegramChats)).toHaveLength(0);
  });

  it("needs the kitchen passcode to connect or send", async () => {
    env.KITCHEN_PASSCODE = "secret";
    expect((await connect(fakeTelegram().f)).status).toBe(401);
    expect((await telegramSendHandler(post({ supplierId: 1, text: "x" }), { db, now: NOW, env: ENV, slug: SLUG })).status).toBe(401);
  });
});

describe("Telegram on a laptop (no webhook)", () => {
  it("fetches new messages itself: a supplier's Start links them, then their message comes in, each once", async () => {
    const t = fakeTelegram({ setWebhook: { ok: false, description: "HTTPS url must be provided for webhook" } });
    await connect(t.f);
    const [bot] = await db.select().from(telegramBots);
    expect(bot.webhookOk).toBe(false);
    const code = new URL((await supplierLinks(db, SLUG)).find((l) => l.name === "Huerta Fresca")!.link!).searchParams.get("start");

    const updates = [
      { update_id: 10, message: { message_id: 1, chat: { id: 777 }, from: { first_name: "Marta" }, text: `/start ${code}` } },
      { update_id: 11, message: { message_id: 2, chat: { id: 777 }, text: "Lunes: 10 kg plátanos" } },
    ];
    const calls: Array<Record<string, unknown>> = [];
    const f = (async (url: string, init?: RequestInit) => {
      const method = String(url).split("/").pop()!;
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (method === "getUpdates") calls.push(body);
      const result = method === "getUpdates" ? (body.offset ? [] : updates) : { message_id: 5 };
      return new Response(JSON.stringify({ ok: true, result }));
    }) as unknown as typeof fetch;

    const jobs: Array<() => Promise<void>> = [];
    expect(await pullTelegramUpdates(db, { reader, now: NOW, env: ENV, slug: SLUG, fetch: f, defer: (j) => jobs.push(j) })).toBe(2);
    expect(calls.at(-1)).toMatchObject({ offset: 12 });
    expect((await supplierLinks(db, SLUG)).find((l) => l.name === "Huerta Fresca")).toMatchObject({ linked: true, who: "Marta" });
    const msgs = await db.select().from(whatsappMessages);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ channel: "telegram", body: "Lunes: 10 kg plátanos" });
    expect(jobs).toHaveLength(1);
  });

  it("leaves it to the webhook when Telegram can reach the server", async () => {
    const t = fakeTelegram();
    await connect(t.f);
    const before = t.calls.length;
    expect(await pullTelegramUpdates(db, { reader, now: NOW, env: ENV, slug: SLUG, fetch: t.f, defer: () => {} })).toBe(0);
    expect(t.calls.length).toBe(before);
  });
});

describe("orders a linked supplier sends", () => {
  it("are saved as deliveries straight away, without a tap", async () => {
    const t = fakeTelegram();
    await connect(t.f);
    const [bot] = await db.select().from(telegramBots);
    const [sup] = await db.select().from(suppliers).where(eq(suppliers.name, "Huerta Fresca"));
    await db.insert(telegramChats).values({ restaurantSlug: SLUG, supplierName: sup.name, chatId: "555" });
    const before = (await db.select().from(deliveries)).length;
    const lineReader: OrderReader = {
      readOrders: async () => [{ date: "2026-12-19", item: "Bananas", quantity: 12, unit: "kg", price_per_unit: null, category: "fruit" }],
    };
    const jobs: Array<() => Promise<void>> = [];
    await telegramWebhookHandler(hook(bot.webhookSecret!, { message_id: 3, date: Math.floor(NOW.getTime() / 1000), chat: { id: 555 }, text: "Mañana: 12 kg plátanos" }), {
      db, reader: lineReader, now: NOW, env: ENV, fetch: t.f, defer: (j) => jobs.push(j),
    });
    for (const j of jobs) await j();
    const [m] = await db.select().from(whatsappMessages);
    expect(m.status).toBe("saved");
    expect((await db.select().from(deliveries)).length).toBeGreaterThan(before);
    const [after] = await db.select().from(suppliers).where(eq(suppliers.id, sup.id));
    expect(after.phone).toBe(sup.phone);
  });
});
