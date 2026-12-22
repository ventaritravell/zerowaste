/**
 * Phone-as-camera pairing. The PC shows a QR with a random code; the phone and the PC then swap a
 * few short messages here (the video link's setup), and from then on the video goes straight from
 * the phone to the PC. Messages older than 10 minutes are deleted on every write.
 */
import { and, asc, eq, gt, lt, ne } from "drizzle-orm";
import type { Db } from "../db/client";
import { cameraSignals } from "../db/schema";
import { isAuthorized, unauthorized } from "../lib/auth";

const KEEP_MS = 10 * 60_000;
const MAX_BODY = 32_000; // a video offer with its addresses is ~3–6 KB
const MAX_PER_CODE = 100; // a phone retrying every 10–30 s for 10 minutes stays well under
const SENDERS = ["phone", "pc"] as const;
type Sender = (typeof SENDERS)[number];

/** Long and random, so nobody can guess a code and join someone else's camera. */
export const validCode = (c: unknown): c is string => typeof c === "string" && /^[A-Za-z0-9_-]{20,64}$/.test(c);
const validSender = (s: unknown): s is Sender => SENDERS.includes(s as Sender);

export async function postSignalHandler(req: Request, code: string, deps: { db: Db; now: Date }) {
  if (!(await isAuthorized(req))) return unauthorized();
  if (!validCode(code)) return Response.json({ error: "bad_code" }, { status: 400 });
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: "bad_json" }, { status: 400 });
  }
  const { from, body } = (raw ?? {}) as { from?: unknown; body?: unknown };
  if (!validSender(from) || typeof body !== "string" || !body || body.length > MAX_BODY) {
    return Response.json({ error: "bad_message" }, { status: 400 });
  }
  const { db, now } = deps;
  await db.delete(cameraSignals).where(lt(cameraSignals.createdAt, new Date(now.getTime() - KEEP_MS)));
  const used = await db.select({ id: cameraSignals.id }).from(cameraSignals).where(eq(cameraSignals.code, code));
  if (used.length >= MAX_PER_CODE) return Response.json({ error: "too_many" }, { status: 429 });
  const [row] = await db.insert(cameraSignals).values({ code, sender: from, body, createdAt: now }).returning({ id: cameraSignals.id });
  return Response.json({ id: row.id });
}

/** The other side's messages after `after`, oldest first. */
export async function getSignalsHandler(req: Request, code: string, deps: { db: Db; now: Date }) {
  if (!(await isAuthorized(req))) return unauthorized();
  const url = new URL(req.url);
  const me = url.searchParams.get("me");
  const after = Number(url.searchParams.get("after") ?? 0);
  if (!validCode(code) || !validSender(me) || !Number.isFinite(after)) return Response.json({ error: "bad_request" }, { status: 400 });
  const since = new Date(deps.now.getTime() - KEEP_MS);
  const rows = await deps.db
    .select({ id: cameraSignals.id, body: cameraSignals.body })
    .from(cameraSignals)
    .where(and(eq(cameraSignals.code, code), ne(cameraSignals.sender, me), gt(cameraSignals.id, after), gt(cameraSignals.createdAt, since)))
    .orderBy(asc(cameraSignals.id));
  return Response.json({ messages: rows }, { headers: { "cache-control": "no-store" } });
}
