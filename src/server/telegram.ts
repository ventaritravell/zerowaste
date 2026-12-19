import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { suppliers, telegramBots, telegramChats, whatsappMessages } from "@/db/schema";
import { isAuthorized, unauthorized } from "@/lib/auth";
import type { OrderReader } from "@/vision/types";
import { ownSupplier } from "./imports";
import { DEFAULT_SLUG, currentRestaurant } from "./restaurant";
import { MissingSecretKeyError, hasSecretKey, open, seal, secretKeyFrom } from "./secretBox";
import { readMessage } from "./whatsapp";

/**
 * Orders by Telegram. The shop makes a bot with @BotFather and pastes its token here; each
 * supplier opens their personal link to the bot once (Telegram bots can only write to people who
 * started a chat with them). After that, orders go out with one tap and replies come back in.
 */
type Env = Record<string, string | undefined>;
type Api<T> = { ok: boolean; result?: T; description?: string; error_code?: number };

export async function tg<T = unknown>(token: string, method: string, body: unknown, f: typeof fetch = fetch): Promise<Api<T>> {
  const res = await f(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  }).catch(() => null);
  if (!res) return { ok: false, description: "unreachable" };
  return ((await res.json().catch(() => null)) as Api<T>) ?? { ok: false, error_code: res.status };
}

export async function getBot(db: Db, slug = DEFAULT_SLUG) {
  const [row] = await db.select().from(telegramBots).where(eq(telegramBots.restaurantSlug, slug)).limit(1);
  return row ?? null;
}

function botToken(row: { status: string; tokenEnc: string | null } | null, env: Env): string | null {
  if (row?.status !== "connected" || !row.tokenEnc) return null;
  try {
    return open(row.tokenEnc, secretKeyFrom(env));
  } catch {
    return null;
  }
}

export type TelegramState = "connected" | "skipped" | "not_started";

export async function telegramState(db: Db, slug = DEFAULT_SLUG): Promise<TelegramState> {
  const row = await getBot(db, slug);
  if (row?.status === "connected") return "connected";
  return row?.status === "skipped" ? "skipped" : "not_started";
}

/** The code in a supplier's personal link. Made from a per-bot secret, so links can't be guessed. */
export function linkCode(secret: string, supplierName: string): string {
  return "s" + createHmac("sha256", secret).update(supplierName.trim().toLowerCase()).digest("base64url").slice(0, 22);
}

export type SupplierLink = { id: number; name: string; link: string | null; linked: boolean; who: string | null };

/** Every supplier with their link to the bot, and whether they've opened it yet. */
export async function supplierLinks(db: Db, slug = DEFAULT_SLUG): Promise<SupplierLink[]> {
  const rest = await currentRestaurant(db, slug);
  if (!rest) return [];
  const [bot, sups, chats] = await Promise.all([
    getBot(db, slug),
    db.select().from(suppliers).where(eq(suppliers.restaurantId, rest.id)).orderBy(suppliers.name),
    db.select().from(telegramChats).where(eq(telegramChats.restaurantSlug, slug)),
  ]);
  const ready = bot?.status === "connected" && bot.botUsername && bot.webhookSecret;
  return sups.map((s) => {
    const chat = chats.find((c) => c.supplierName === s.name);
    return {
      id: s.id,
      name: s.name,
      link: ready ? `https://t.me/${bot.botUsername}?start=${linkCode(bot.webhookSecret!, s.name)}` : null,
      linked: !!chat,
      who: chat?.who ?? null,
    };
  });
}

export async function telegramView(db: Db, slug = DEFAULT_SLUG, env: Env = process.env) {
  const bot = await getBot(db, slug);
  return {
    state: await telegramState(db, slug),
    botUsername: bot?.status === "connected" ? bot.botUsername : null,
    webhookOk: bot?.status === "connected" ? bot.webhookOk : false,
    canSave: hasSecretKey(secretKeyFrom(env)),
  };
}

const ConnectBody = z.discriminatedUnion("action", [
  z.object({ action: z.literal("connect"), token: z.string().trim().regex(/^\d{5,15}:[A-Za-z0-9_-]{30,}$/) }),
  z.object({ action: z.literal("skip") }),
  z.object({ action: z.literal("disconnect") }),
]);

type ConnectDeps = { db: Db; siteUrl: string; fetch?: typeof fetch; env?: Env; slug?: string };

/** POST: connect the shop's bot (checked with Telegram, webhook set up), skip for now, or disconnect. */
export async function telegramConnectHandler(req: Request, deps: ConnectDeps): Promise<Response> {
  if (!(await isAuthorized(req))) return unauthorized();
  const parsed = ConnectBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "bad_token" }, { status: 400 });
  const { db } = deps;
  const env = deps.env ?? process.env;
  const slug = deps.slug ?? DEFAULT_SLUG;
  const f = deps.fetch ?? fetch;
  const body = parsed.data;
  const upsert = (values: Partial<typeof telegramBots.$inferInsert>) =>
    db
      .insert(telegramBots)
      .values({ restaurantSlug: slug, ...values, updatedAt: new Date() })
      .onConflictDoUpdate({ target: telegramBots.restaurantSlug, set: { ...values, updatedAt: new Date() } });
  const view = async () => Response.json(await telegramView(db, slug, env));

  if (body.action === "skip") {
    if ((await telegramState(db, slug)) !== "connected") await upsert({ status: "skipped" });
    return view();
  }
  if (body.action === "disconnect") {
    const token = botToken(await getBot(db, slug), env);
    if (token) await tg(token, "deleteWebhook", {}, f);
    await upsert({ status: "skipped", tokenEnc: null, botUsername: null, webhookOk: false });
    return view();
  }

  if (!hasSecretKey(secretKeyFrom(env))) return Response.json({ error: "no_secret_key" }, { status: 503 });
  const me = await tg<{ username?: string; is_bot?: boolean }>(body.token, "getMe", {}, f);
  if (me.description === "unreachable") return Response.json({ error: "telegram_unreachable" }, { status: 502 });
  if (!me.ok || !me.result?.username) return Response.json({ error: "bad_token" }, { status: 400 });

  const row = await getBot(db, slug);
  // keep the same secret when reconnecting, so suppliers' links keep working
  const secret = row?.webhookSecret ?? randomBytes(24).toString("base64url");
  const hook = await tg(body.token, "setWebhook", { url: `${deps.siteUrl}/api/telegram/webhook`, secret_token: secret, allowed_updates: ["message"] }, f);
  try {
    await upsert({ status: "connected", tokenEnc: seal(body.token, secretKeyFrom(env)), botUsername: me.result.username, webhookSecret: secret, webhookOk: hook.ok });
  } catch (e) {
    if (e instanceof MissingSecretKeyError) return Response.json({ error: "no_secret_key" }, { status: 503 });
    throw e;
  }
  return view();
}

type TgMessage = { message_id: number; date?: number; text?: string; chat: { id: number }; from?: { first_name?: string; last_name?: string; username?: string } };

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** POST from Telegram: a supplier tapped Start on their link, or wrote to the bot. */
export async function telegramWebhookHandler(
  req: Request,
  deps: { db: Db; reader: OrderReader; now: Date; fetch?: typeof fetch; env?: Env; defer: (job: () => Promise<void>) => void },
): Promise<Response> {
  const { db } = deps;
  const env = deps.env ?? process.env;
  const header = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  const bots = header ? await db.select().from(telegramBots).where(eq(telegramBots.webhookSecret, header)) : [];
  const bot = bots.find((b) => b.status === "connected" && b.webhookSecret && same(b.webhookSecret, header));
  if (!bot) return Response.json({ error: "bad_secret" }, { status: 401 });

  const update = (await req.json().catch(() => null)) as { message?: TgMessage } | null;
  if (update?.message) await handleMessage(bot, update.message, { ...deps, env });
  return Response.json({ ok: true });
}

type Bot = typeof telegramBots.$inferSelect;
type HandleDeps = { db: Db; reader: OrderReader; now: Date; fetch?: typeof fetch; env: Env; defer: (job: () => Promise<void>) => void };

/** One message to the bot: a supplier tapping Start on their link, or writing an order or a reply. */
async function handleMessage(bot: Bot, msg: TgMessage, deps: HandleDeps): Promise<void> {
  const { db, env } = deps;
  if (!msg?.text || !msg.chat?.id) return;
  const chatId = String(msg.chat.id);
  const rest = await currentRestaurant(db, bot.restaurantSlug);
  if (!rest) return;
  const token = botToken(bot, env);
  const reply = (text: string) => (token ? tg(token, "sendMessage", { chat_id: chatId, text }, deps.fetch) : null);
  const sups = await db.select().from(suppliers).where(eq(suppliers.restaurantId, rest.id));

  if (msg.text.startsWith("/start")) {
    const code = msg.text.split(/\s+/)[1] ?? "";
    const sup = sups.find((s) => same(linkCode(bot.webhookSecret!, s.name), code));
    if (!sup) {
      await reply(`Hi! This is ${rest.name}'s order bot. Ask ${rest.name} for your personal link to connect.`);
      return;
    }
    const who = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(" ") || (msg.from?.username ? `@${msg.from.username}` : null);
    await db
      .insert(telegramChats)
      .values({ restaurantSlug: bot.restaurantSlug, supplierName: sup.name, chatId, who })
      .onConflictDoUpdate({ target: [telegramChats.restaurantSlug, telegramChats.supplierName], set: { chatId, who, linkedAt: deps.now } });
    await reply(`Connected ✅ ${rest.name}'s orders for ${sup.name} will arrive here. You can reply in this chat.`);
    return;
  }

  const [chat] = await db
    .select()
    .from(telegramChats)
    .where(and(eq(telegramChats.restaurantSlug, bot.restaurantSlug), eq(telegramChats.chatId, chatId)))
    .limit(1);
  const sec = Number(msg.date);
  const [row] = await db
    .insert(whatsappMessages)
    .values({
      restaurantId: rest.id,
      channel: "telegram",
      waId: `tg-${chatId}-${msg.message_id}`,
      direction: "in",
      phone: `tg:${chatId}`,
      supplierId: sups.find((s) => s.name === chat?.supplierName)?.id ?? null,
      body: msg.text.slice(0, 20_000),
      at: Number.isFinite(sec) && sec > 0 ? new Date(sec * 1000) : deps.now,
    })
    .onConflictDoNothing({ target: whatsappMessages.waId })
    .returning({ id: whatsappMessages.id });
  if (row) deps.defer(() => readMessage(db, row.id, deps.reader, deps.now));
  return;
}

let pulling: Promise<number> | null = null;

/**
 * When Telegram can't reach this server (on a laptop, localhost), the app fetches new messages
 * itself instead. Returns how many came in. Does nothing when the webhook works.
 */
export function pullTelegramUpdates(db: Db, deps: Omit<HandleDeps, "db" | "env"> & { env?: Env; slug?: string }): Promise<number> {
  pulling ??= (async () => {
    const env = deps.env ?? process.env;
    const bot = await getBot(db, deps.slug ?? DEFAULT_SLUG);
    const token = botToken(bot, env);
    if (!bot || !token || bot.webhookOk) return 0;
    const got = await tg<Array<{ update_id: number; message?: TgMessage }>>(token, "getUpdates", { timeout: 0, allowed_updates: ["message"] }, deps.fetch);
    const updates = got.ok ? (got.result ?? []) : [];
    for (const u of updates) if (u.message) await handleMessage(bot, u.message, { ...deps, db, env });
    // tell Telegram these are handled, so they don't come again
    if (updates.length) await tg(token, "getUpdates", { offset: Math.max(...updates.map((u) => u.update_id)) + 1, limit: 1, timeout: 0 }, deps.fetch);
    return updates.length;
  })().finally(() => {
    pulling = null;
  });
  return pulling;
}

const SendBody = z.object({ supplierId: z.number().int().positive(), text: z.string().trim().min(1).max(4000) });

/** POST: sends next week's order from the shop's bot to the supplier's Telegram chat. */
export async function telegramSendHandler(req: Request, deps: { db: Db; now: Date; fetch?: typeof fetch; env?: Env; slug?: string }): Promise<Response> {
  if (!(await isAuthorized(req))) return unauthorized();
  const parsed = SendBody.safeParse(await req.json().catch(() => null));
  const { db } = deps;
  const env = deps.env ?? process.env;
  const slug = deps.slug ?? DEFAULT_SLUG;
  const rest = await currentRestaurant(db, slug);
  if (!parsed.success || !rest) return Response.json({ error: "bad_request" }, { status: 400 });
  const token = botToken(await getBot(db, slug), env);
  if (!token) return Response.json({ error: "not_configured" }, { status: 503 });
  const sup = await ownSupplier(db, rest.id, parsed.data.supplierId);
  if (!sup) return Response.json({ error: "bad_request" }, { status: 400 });
  const [chat] = await db
    .select()
    .from(telegramChats)
    .where(and(eq(telegramChats.restaurantSlug, slug), eq(telegramChats.supplierName, sup.name)))
    .limit(1);
  if (!chat) return Response.json({ error: "not_linked" }, { status: 409 });

  const sent = await tg<{ message_id: number }>(token, "sendMessage", { chat_id: chat.chatId, text: parsed.data.text }, deps.fetch);
  if (!sent.ok) {
    console.warn("telegram send failed:", sent.error_code, sent.description);
    if (sent.error_code === 401) return Response.json({ error: "token_expired" }, { status: 502 });
    if (sent.error_code === 403 || sent.error_code === 400) return Response.json({ error: "blocked" }, { status: 409 });
    return Response.json({ error: "send_failed" }, { status: 502 });
  }
  await db.insert(whatsappMessages).values({
    restaurantId: rest.id,
    channel: "telegram",
    waId: `tg-${chat.chatId}-${sent.result?.message_id ?? deps.now.getTime()}`,
    direction: "out",
    phone: `tg:${chat.chatId}`,
    supplierId: sup.id,
    body: parsed.data.text,
    at: deps.now,
    status: "sent",
  });
  return Response.json({ sent: true, to: chat.who ?? sup.name });
}
