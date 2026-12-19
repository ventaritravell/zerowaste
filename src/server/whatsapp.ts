import { createHmac, timingSafeEqual } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { suppliers, whatsappMessages } from "@/db/schema";
import { isAuthorized, unauthorized } from "@/lib/auth";
import { VisionUnavailableError, type OrderReader } from "@/vision/types";
import { LineSchema, ownSupplier, saveLines, toImportLines } from "./imports";
import { currentRestaurant, restaurantIngredients } from "./restaurant";

/**
 * WhatsApp Cloud API (Meta). The shop gets its own WhatsApp number; the distributor writes to it,
 * Meta posts each message to /api/whatsapp/webhook, and orders go back out through the same number.
 */
export type WhatsappConfig = {
  /** access token (Meta app → WhatsApp → API setup) */
  token: string;
  /** the number's id, not the phone number itself */
  phoneNumberId: string;
  /** signs every webhook call; proves a message really came from Meta */
  appSecret: string;
  /** any word you choose; Meta sends it back once when you connect the webhook */
  verifyToken: string;
  apiVersion: string;
};

export function whatsappConfig(env: Record<string, string | undefined> = process.env): WhatsappConfig {
  return {
    token: env.WHATSAPP_TOKEN ?? "",
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID ?? "",
    appSecret: env.WHATSAPP_APP_SECRET ?? "",
    verifyToken: env.WHATSAPP_VERIFY_TOKEN ?? "",
    apiVersion: env.WHATSAPP_API_VERSION || "v23.0",
  };
}

const digits = (s: string) => s.replace(/\D/g, "");
const bad = (error = "bad_request") => Response.json({ error }, { status: 400 });

/** GET: Meta checks the webhook once, when you connect it. */
export async function verifyWebhookHandler(req: Request, cfg: WhatsappConfig): Promise<Response> {
  const q = new URL(req.url).searchParams;
  const token = q.get("hub.verify_token") ?? "";
  if (q.get("hub.mode") !== "subscribe" || !cfg.verifyToken || token !== cfg.verifyToken) {
    return new Response("forbidden", { status: 403 });
  }
  return new Response(q.get("hub.challenge") ?? "", { status: 200, headers: { "content-type": "text/plain" } });
}

function signatureOk(raw: string, header: string | null, secret: string): boolean {
  if (!secret || !header?.startsWith("sha256=")) return false;
  const want = Buffer.from(createHmac("sha256", secret).update(raw).digest("hex"));
  const got = Buffer.from(header.slice(7));
  return want.length === got.length && timingSafeEqual(want, got);
}

type MetaText = { id: string; from: string; timestamp?: string; type: string; text?: { body?: string } };

function textMessages(payload: unknown): MetaText[] {
  const entries = (payload as { entry?: Array<{ changes?: Array<{ value?: { messages?: MetaText[] } }> }> })?.entry ?? [];
  return entries.flatMap((e) => e.changes ?? []).flatMap((c) => c.value?.messages ?? [])
    .filter((m) => m?.type === "text" && typeof m.id === "string" && typeof m.from === "string" && !!m.text?.body);
}

/** Reads the order out of one stored message. Never throws: a failure is kept on the message. */
export async function readMessage(db: Db, messageId: number, reader: OrderReader, now: Date): Promise<void> {
  const [m] = await db.select().from(whatsappMessages).where(eq(whatsappMessages.id, messageId)).limit(1);
  if (!m) return;
  const catalog = await restaurantIngredients(db, m.restaurantId);
  try {
    const read = await reader.readOrders({ text: `${m.at.toISOString().slice(0, 10)} - distributor: ${m.body}` }, catalog.map((c) => c.name), now);
    const lines = toImportLines(read, catalog, now);
    // a Telegram supplier is known for sure (they opened their own link), so what they send is saved straight away
    const sup = m.channel === "telegram" && m.supplierId && lines.length ? await ownSupplier(db, m.restaurantId, m.supplierId) : null;
    if (sup && (await saveLines(db, m.restaurantId, sup, lines))) {
      await db.update(whatsappMessages).set({ lines, status: "saved" }).where(eq(whatsappMessages.id, m.id));
      return;
    }
    await db.update(whatsappMessages).set({ lines, status: lines.length ? "pending" : "nothing" }).where(eq(whatsappMessages.id, m.id));
  } catch (e) {
    if (!(e instanceof VisionUnavailableError)) console.error("whatsapp read failed:", e);
    await db.update(whatsappMessages).set({ status: "failed" }).where(eq(whatsappMessages.id, m.id));
  }
}

/**
 * POST: a message for the shop's number. Stored at once and answered fast (Meta retries slow
 * webhooks); reading the order happens afterwards, in `defer`.
 */
export async function receiveWebhookHandler(
  req: Request,
  deps: { db: Db; reader: OrderReader; now: Date; cfg: WhatsappConfig; defer: (job: () => Promise<void>) => void },
): Promise<Response> {
  const raw = await req.text();
  if (!signatureOk(raw, req.headers.get("x-hub-signature-256"), deps.cfg.appSecret)) {
    return Response.json({ error: "bad_signature" }, { status: 401 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return bad();
  }
  const { db } = deps;
  const rest = await currentRestaurant(db);
  if (!rest) return Response.json({ ok: true });
  const sups = await db.select().from(suppliers).where(eq(suppliers.restaurantId, rest.id));

  for (const msg of textMessages(payload)) {
    const phone = digits(msg.from);
    const sec = Number(msg.timestamp);
    const [row] = await db
      .insert(whatsappMessages)
      .values({
        restaurantId: rest.id,
        waId: msg.id,
        direction: "in",
        phone,
        supplierId: sups.find((s) => s.phone && digits(s.phone) === phone)?.id ?? null,
        body: msg.text!.body!.slice(0, 20_000),
        at: Number.isFinite(sec) && sec > 0 ? new Date(sec * 1000) : deps.now,
      })
      .onConflictDoNothing({ target: whatsappMessages.waId })
      .returning({ id: whatsappMessages.id });
    if (row) deps.defer(() => readMessage(db, row.id, deps.reader, deps.now));
  }
  return Response.json({ ok: true });
}

/** GET: the chat with the distributor(s), oldest first, for the orders page. */
export async function inboxHandler(req: Request, { db, configured }: { db: Db; configured?: boolean }): Promise<Response> {
  if (!(await isAuthorized(req))) return unauthorized();
  const rest = await currentRestaurant(db);
  if (!rest) return Response.json({ messages: [] });
  const latest = await db
    .select()
    .from(whatsappMessages)
    .where(eq(whatsappMessages.restaurantId, rest.id))
    .orderBy(desc(whatsappMessages.at), desc(whatsappMessages.id))
    .limit(40);
  const messages = latest.reverse().map((m) => ({
    id: m.id,
    direction: m.direction,
    phone: m.phone,
    supplierId: m.supplierId,
    body: m.body,
    at: m.at.toISOString(),
    lines: m.lines,
    status: m.status,
  }));
  return Response.json({ messages, configured: configured ?? !!whatsappConfig().phoneNumberId });
}

const ActionBody = z.union([
  z.object({ action: z.literal("save"), supplierId: z.number().int().positive(), lines: z.array(LineSchema).max(500).optional() }),
  z.object({ action: z.literal("dismiss") }),
  z.object({ action: z.literal("retry") }),
]);

/** POST: save the order a message carried (as past deliveries), dismiss it, or read it again. */
export async function messageActionHandler(
  req: Request,
  id: number,
  deps: { db: Db; reader?: OrderReader; now?: Date },
): Promise<Response> {
  if (!(await isAuthorized(req))) return unauthorized();
  const parsed = ActionBody.safeParse(await req.json().catch(() => null));
  const { db } = deps;
  const rest = await currentRestaurant(db);
  if (!parsed.success || !rest || !Number.isInteger(id)) return bad();
  const [m] = await db
    .select()
    .from(whatsappMessages)
    .where(and(eq(whatsappMessages.id, id), eq(whatsappMessages.restaurantId, rest.id), eq(whatsappMessages.direction, "in")))
    .limit(1);
  if (!m) return Response.json({ error: "not_found" }, { status: 404 });
  const body = parsed.data;

  if (body.action === "dismiss") {
    await db.update(whatsappMessages).set({ status: "dismissed" }).where(eq(whatsappMessages.id, m.id));
    return Response.json({ status: "dismissed" });
  }
  if (body.action === "retry") {
    if (!deps.reader) return bad();
    await readMessage(db, m.id, deps.reader, deps.now ?? new Date());
    const [again] = await db.select().from(whatsappMessages).where(eq(whatsappMessages.id, m.id));
    return Response.json({ status: again.status, lines: again.lines });
  }
  if (m.status !== "pending") return Response.json({ error: "already_" + m.status }, { status: 409 });
  const sup = await ownSupplier(db, rest.id, body.supplierId);
  if (!sup) return bad();
  const result = await saveLines(db, rest.id, sup, body.lines ?? m.lines);
  if (!result) return bad();
  await db.update(whatsappMessages).set({ status: "saved", supplierId: sup.id }).where(eq(whatsappMessages.id, m.id));
  if (!sup.phone && m.channel !== "telegram") await db.update(suppliers).set({ phone: "+" + m.phone }).where(eq(suppliers.id, sup.id));
  return Response.json({ status: "saved", ...result });
}

const SendBody = z.object({ supplierId: z.number().int().positive(), text: z.string().trim().min(1).max(4000) });

/** POST: sends next week's order from the shop's WhatsApp number to the distributor. */
export async function sendHandler(
  req: Request,
  deps: { db: Db; now: Date; cfg: WhatsappConfig; fetch?: typeof fetch },
): Promise<Response> {
  if (!(await isAuthorized(req))) return unauthorized();
  const parsed = SendBody.safeParse(await req.json().catch(() => null));
  const { db, cfg } = deps;
  const rest = await currentRestaurant(db);
  if (!parsed.success || !rest) return bad();
  if (!cfg.token || !cfg.phoneNumberId) return Response.json({ error: "not_configured" }, { status: 503 });
  const sup = await ownSupplier(db, rest.id, parsed.data.supplierId);
  if (!sup) return bad();

  // the distributor's saved number, else whoever last wrote to the shop's number
  let to = sup.phone ? digits(sup.phone) : "";
  if (!to) {
    const [last] = await db
      .select({ phone: whatsappMessages.phone })
      .from(whatsappMessages)
      .where(and(eq(whatsappMessages.restaurantId, rest.id), eq(whatsappMessages.direction, "in")))
      .orderBy(desc(whatsappMessages.at), desc(whatsappMessages.id))
      .limit(1);
    to = last?.phone ?? "";
  }
  if (!to) return bad("no_number");

  const res = await (deps.fetch ?? fetch)(`https://graph.facebook.com/${cfg.apiVersion}/${cfg.phoneNumberId}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${cfg.token}`, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { body: parsed.data.text } }),
  });
  const reply = (await res.json().catch(() => ({}))) as { messages?: Array<{ id: string }>; error?: { code?: number; message?: string } };
  if (!res.ok) {
    console.warn("whatsapp send failed:", res.status, reply.error?.code, reply.error?.message);
    // Meta only allows free text within 24 h of the other side's last message
    if (reply.error?.code === 131047) return Response.json({ error: "outside_24h" }, { status: 409 });
    if (reply.error?.code === 131030) return Response.json({ error: "not_allowed_recipient" }, { status: 409 });
    if (res.status === 401 || reply.error?.code === 190) return Response.json({ error: "token_expired" }, { status: 502 });
    return Response.json({ error: "send_failed" }, { status: 502 });
  }
  await db.insert(whatsappMessages).values({
    restaurantId: rest.id,
    waId: reply.messages?.[0]?.id ?? `out-${deps.now.getTime()}`,
    direction: "out",
    phone: to,
    supplierId: sup.id,
    body: parsed.data.text,
    at: deps.now,
    status: "sent",
  });
  return Response.json({ sent: true, to });
}

