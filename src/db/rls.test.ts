import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createMemoryDb } from "./client";

describe("row level security", () => {
  it("is on for every app table, so Supabase's public Data API can't read or write them", async () => {
    const db = await createMemoryDb();
    const res = await db.execute(sql`select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'`);
    const rows = (res as unknown as { rows: Array<{ relname: string; relrowsecurity: boolean }> }).rows;
    const app = rows.filter((r) => !r.relname.startsWith("__"));
    expect(app.map((r) => r.relname).sort()).toEqual(["deliveries", "ingredients", "orders", "restaurants", "suppliers", "telegram_bots", "telegram_chats", "waste_logs", "whatsapp_accounts", "whatsapp_messages"]);
    expect(app.every((r) => r.relrowsecurity)).toBe(true);
  });
});
