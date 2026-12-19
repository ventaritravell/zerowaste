import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Locks a secret (a shop's Telegram or WhatsApp token) before it goes in the database: AES-256-GCM
 * with a key made from ZWK_SECRET_KEY. Someone who reads the table without that key gets nothing useful.
 */
export class MissingSecretKeyError extends Error {
  constructor() {
    super("ZWK_SECRET_KEY is not set");
  }
}

/** The server's key: ZWK_SECRET_KEY (WHATSAPP_SECRET_KEY is still read, its earlier name). */
export const secretKeyFrom = (env: Record<string, string | undefined> = process.env) => env.ZWK_SECRET_KEY || env.WHATSAPP_SECRET_KEY;

function key(raw = secretKeyFrom()): Buffer {
  if (!raw || raw.trim().length < 16) throw new MissingSecretKeyError();
  return createHash("sha256").update(raw.trim()).digest();
}

export const hasSecretKey = (raw = secretKeyFrom()) => !!raw && raw.trim().length >= 16;

export function seal(plain: string, raw?: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(raw), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), body.toString("base64")].join(".");
}

/** The secret back, or null if it was locked with another key or has been tampered with. */
export function open(sealed: string, raw?: string): string | null {
  const [v, iv, tag, body] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || !body) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", key(raw), Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(body, "base64")), d.final()]).toString("utf8");
  } catch (e) {
    if (e instanceof MissingSecretKeyError) throw e;
    return null;
  }
}
