import { after } from "next/server";
import { getDb } from "@/db/client";
import { telegramWebhookHandler } from "@/server/telegram";
import { getOrderReader } from "@/vision";

// Telegram posts every message to the bot here. No passcode: it's checked with the bot's secret instead.
export const maxDuration = 60;

export async function POST(req: Request) {
  return telegramWebhookHandler(req, {
    db: await getDb(),
    reader: getOrderReader(),
    now: new Date(),
    // answer Telegram first, then read the order with Gemini
    defer: (job) => after(job),
  });
}
