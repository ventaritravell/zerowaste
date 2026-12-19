import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { whatsappAccounts } from "@/db/schema";
import { isAuthorized, unauthorized } from "@/lib/auth";
import { DEFAULT_SLUG } from "./restaurant";
import { MissingSecretKeyError, hasSecretKey, open, seal, secretKeyFrom } from "./secretBox";
import { whatsappConfig, type WhatsappConfig } from "./whatsapp";

/**
 * Each shop connects its own WhatsApp Business number from the app (the Connect WhatsApp page),
 * or skips it and sends orders by hand. The deployment's env settings still work as a fallback.
 */
export type SetupState = "connected" | "skipped" | "not_started";

export async function getWhatsappAccount(db: Db, slug = DEFAULT_SLUG) {
  const [row] = await db.select().from(whatsappAccounts).where(eq(whatsappAccounts.restaurantSlug, slug)).limit(1);
  return row ?? null;
}

function unlock(sealed: string | null, key?: string): string | null {
  if (!sealed) return null;
  try {
    return open(sealed, key);
  } catch {
    return null; // no key on this server
  }
}

/** The settings to send and receive with: the shop's own number if it connected one, else the env's. */
export async function resolveWhatsappConfig(db: Db, slug = DEFAULT_SLUG, env: Record<string, string | undefined> = process.env): Promise<WhatsappConfig> {
  const base = whatsappConfig(env);
  const row = await getWhatsappAccount(db, slug);
  if (row?.status !== "connected" || !row.phoneNumberId) return base;
  const token = unlock(row.tokenEnc, secretKeyFrom(env));
  if (!token) return base;
  return {
    ...base,
    token,
    phoneNumberId: row.phoneNumberId,
    appSecret: unlock(row.appSecretEnc, secretKeyFrom(env)) ?? base.appSecret,
    verifyToken: row.verifyToken || base.verifyToken,
  };
}

export async function setupState(db: Db, slug = DEFAULT_SLUG, env: Record<string, string | undefined> = process.env): Promise<SetupState> {
  const row = await getWhatsappAccount(db, slug);
  if (row?.status === "connected") return "connected";
  const base = whatsappConfig(env);
  if (base.token && base.phoneNumberId) return "connected";
  return row?.status === "skipped" ? "skipped" : "not_started";
}

const Body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("connect"),
    phoneNumberId: z.string().trim().regex(/^\d{6,30}$/),
    token: z.string().trim().min(20).max(1000),
    appSecret: z.string().trim().max(200).optional(),
  }),
  z.object({ action: z.literal("skip") }),
  z.object({ action: z.literal("disconnect") }),
]);

type Deps = { db: Db; fetch?: typeof fetch; env?: Record<string, string | undefined>; slug?: string };

/** What the Connect WhatsApp page shows. Never includes the token or app secret. */
export async function connectionView(db: Db, slug = DEFAULT_SLUG, env: Record<string, string | undefined> = process.env) {
  const row = await getWhatsappAccount(db, slug);
  const state = await setupState(db, slug, env);
  return {
    state,
    fromEnv: state === "connected" && row?.status !== "connected",
    displayPhone: row?.status === "connected" ? row.displayPhone : null,
    phoneNumberId: row?.status === "connected" ? row.phoneNumberId : null,
    receives: row?.status === "connected" ? !!row.appSecretEnc : false,
    verifyToken: row?.status === "connected" ? row.verifyToken : null,
    canSave: hasSecretKey(secretKeyFrom(env)),
  };
}

/** POST: connect the shop's number (checked with Meta first), skip for now, or disconnect. */
export async function connectionHandler(req: Request, deps: Deps): Promise<Response> {
  if (!(await isAuthorized(req))) return unauthorized();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "bad_request" }, { status: 400 });
  const { db } = deps;
  const env = deps.env ?? process.env;
  const slug = deps.slug ?? DEFAULT_SLUG;
  const body = parsed.data;
  const upsert = (values: Partial<typeof whatsappAccounts.$inferInsert>) =>
    db
      .insert(whatsappAccounts)
      .values({ restaurantSlug: slug, ...values, updatedAt: new Date() })
      .onConflictDoUpdate({ target: whatsappAccounts.restaurantSlug, set: { ...values, updatedAt: new Date() } });

  if (body.action === "skip") {
    const row = await getWhatsappAccount(db, slug);
    if (row?.status !== "connected") await upsert({ status: "skipped" });
    return Response.json(await connectionView(db, slug, env));
  }
  if (body.action === "disconnect") {
    await upsert({ status: "skipped", phoneNumberId: null, displayPhone: null, tokenEnc: null, appSecretEnc: null });
    return Response.json(await connectionView(db, slug, env));
  }

  if (!hasSecretKey(secretKeyFrom(env))) return Response.json({ error: "no_secret_key" }, { status: 503 });

  // ask Meta which number this is: proves the token works and the id is right
  const api = whatsappConfig(env).apiVersion;
  const res = await (deps.fetch ?? fetch)(
    `https://graph.facebook.com/${api}/${body.phoneNumberId}?fields=display_phone_number,verified_name`,
    { headers: { authorization: `Bearer ${body.token}` } },
  ).catch(() => null);
  if (!res) return Response.json({ error: "meta_unreachable" }, { status: 502 });
  const info = (await res.json().catch(() => ({}))) as { display_phone_number?: string; error?: { code?: number } };
  if (!res.ok) {
    if (res.status === 401 || info.error?.code === 190) return Response.json({ error: "bad_token" }, { status: 400 });
    return Response.json({ error: "bad_number_id" }, { status: 400 });
  }

  try {
    const row = await getWhatsappAccount(db, slug);
    await upsert({
      status: "connected",
      phoneNumberId: body.phoneNumberId,
      displayPhone: info.display_phone_number ?? null,
      tokenEnc: seal(body.token, secretKeyFrom(env)),
      appSecretEnc: body.appSecret ? seal(body.appSecret, secretKeyFrom(env)) : (row?.appSecretEnc ?? null),
      verifyToken: row?.verifyToken ?? `zw-${randomBytes(9).toString("base64url")}`,
    });
  } catch (e) {
    if (e instanceof MissingSecretKeyError) return Response.json({ error: "no_secret_key" }, { status: 503 });
    throw e;
  }
  return Response.json(await connectionView(db, slug, env));
}
