import { getDb } from "@/db/client";
import { telegramSendHandler } from "@/server/telegram";

export async function POST(req: Request) {
  return telegramSendHandler(req, { db: await getDb(), now: new Date() });
}
