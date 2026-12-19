import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryDb, type Db } from "@/db/client";
import { whatsappAccounts } from "@/db/schema";
import { connectionHandler, connectionView, resolveWhatsappConfig, setupState } from "./whatsappAccount";

const env = process.env as Record<string, string | undefined>;
const savedPass = env.KITCHEN_PASSCODE;
afterEach(() => {
  env.KITCHEN_PASSCODE = savedPass;
});

const KEY = "test-secret-key-for-whatsapp-tokens";
const ENV = { WHATSAPP_SECRET_KEY: KEY, WHATSAPP_APP_SECRET: "env-secret", WHATSAPP_VERIFY_TOKEN: "env-word" };
const SLUG = "verde-smoothies";
const TOKEN = "EAAG" + "x".repeat(40);

const post = (body: unknown) => new Request("http://x/api/whatsapp/connection", { method: "POST", body: JSON.stringify(body) });
const meta = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

let db: Db;
beforeEach(async () => {
  delete env.KITCHEN_PASSCODE;
  db = await createMemoryDb();
});

describe("connecting a shop's own WhatsApp number", () => {
  it("starts not set up, and skipping is remembered", async () => {
    expect(await setupState(db, SLUG, ENV)).toBe("not_started");
    const res = await connectionHandler(post({ action: "skip" }), { db, env: ENV, slug: SLUG });
    expect((await res.json()).state).toBe("skipped");
    expect(await setupState(db, SLUG, ENV)).toBe("skipped");
  });

  it("checks the number with Meta, stores the token locked, and sends with it", async () => {
    const res = await connectionHandler(post({ action: "connect", phoneNumberId: "1098765432", token: TOKEN, appSecret: "shop-secret" }), {
      db,
      env: ENV,
      slug: SLUG,
      fetch: meta(200, { display_phone_number: "+34 600 000 111", verified_name: "Verde" }),
    });
    const view = await res.json();
    expect(view).toMatchObject({ state: "connected", displayPhone: "+34 600 000 111", receives: true });
    expect(JSON.stringify(view)).not.toContain(TOKEN);

    const [row] = await db.select().from(whatsappAccounts);
    expect(row.tokenEnc).not.toContain("EAAG");
    const cfg = await resolveWhatsappConfig(db, SLUG, ENV);
    expect(cfg).toMatchObject({ token: TOKEN, phoneNumberId: "1098765432", appSecret: "shop-secret", verifyToken: row.verifyToken });
  });

  it("says when Meta refuses the token or the number id, and saves nothing", async () => {
    const bad = await connectionHandler(post({ action: "connect", phoneNumberId: "1098765432", token: TOKEN }), { db, env: ENV, slug: SLUG, fetch: meta(401, { error: { code: 190 } }) });
    expect(await bad.json()).toEqual({ error: "bad_token" });
    const wrongId = await connectionHandler(post({ action: "connect", phoneNumberId: "1098765432", token: TOKEN }), { db, env: ENV, slug: SLUG, fetch: meta(400, { error: { code: 100 } }) });
    expect(await wrongId.json()).toEqual({ error: "bad_number_id" });
    expect(await db.select().from(whatsappAccounts)).toHaveLength(0);
  });

  it("won't save a token on a server without the secret key", async () => {
    const res = await connectionHandler(post({ action: "connect", phoneNumberId: "1098765432", token: TOKEN }), { db, env: {}, slug: SLUG, fetch: meta(200, {}) });
    expect(res.status).toBe(503);
    expect((await connectionView(db, SLUG, {})).canSave).toBe(false);
  });

  it("disconnecting forgets the token and falls back to the server's own settings", async () => {
    await connectionHandler(post({ action: "connect", phoneNumberId: "1098765432", token: TOKEN }), { db, env: ENV, slug: SLUG, fetch: meta(200, {}) });
    await connectionHandler(post({ action: "disconnect" }), { db, env: ENV, slug: SLUG });
    const [row] = await db.select().from(whatsappAccounts);
    expect(row).toMatchObject({ status: "skipped", tokenEnc: null });
    expect((await resolveWhatsappConfig(db, SLUG, ENV)).token).toBe("");
  });

  it("a server already set up in its env counts as connected", async () => {
    expect(await setupState(db, SLUG, { WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "1" })).toBe("connected");
  });

  it("needs the kitchen passcode", async () => {
    env.KITCHEN_PASSCODE = "secret";
    const res = await connectionHandler(post({ action: "skip" }), { db, env: ENV, slug: SLUG });
    expect(res.status).toBe(401);
  });
});
