export const COOKIE = "zwk_pass";

/** Cookie value proving the passcode: hex HMAC-SHA256(passcode, "zwk"). Web Crypto, so it runs in proxy and routes. */
export async function passToken(passcode: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(passcode), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode("zwk"));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

let warned = false;

/** True when the request carries the kitchen passcode cookie (or no passcode is configured in local dev; production fails closed). */
export async function isAuthorized(req: Request): Promise<boolean> {
  const pass = process.env.KITCHEN_PASSCODE;
  if (!pass) {
    if (process.env.NODE_ENV === "production") return false;
    if (!warned) console.warn("KITCHEN_PASSCODE is not set: kitchen screens and writes are open.");
    warned = true;
    return true;
  }
  const got = readCookie(req, COOKIE);
  return got !== null && got === (await passToken(pass));
}

export const unauthorized = () => Response.json({ error: "unauthorized" }, { status: 401 });
