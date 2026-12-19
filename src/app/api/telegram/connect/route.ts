import { getDb } from "@/db/client";
import { siteUrlFrom } from "@/lib/siteUrl";
import { telegramConnectHandler } from "@/server/telegram";

// connect the shop's Telegram bot, skip it for now, or disconnect it
export async function POST(req: Request) {
  return telegramConnectHandler(req, { db: await getDb(), siteUrl: siteUrlFrom(req.headers) });
}
