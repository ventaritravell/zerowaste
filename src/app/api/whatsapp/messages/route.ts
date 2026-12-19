import { after } from "next/server";
import { getDb } from "@/db/client";
import { isAuthorized } from "@/lib/auth";
import { inboxHandler } from "@/server/whatsapp";
import { pullTelegramUpdates, telegramState } from "@/server/telegram";
import { getOrderReader } from "@/vision";

// the supplier chat on the orders page (Telegram now; WhatsApp is coming soon)
export async function GET(req: Request) {
  const db = await getDb();
  // where Telegram can't reach this server, fetch new messages first
  if (await isAuthorized(req)) await pullTelegramUpdates(db, { reader: getOrderReader(), now: new Date(), defer: (job) => after(job) }).catch(() => 0);
  return inboxHandler(req, { db, configured: (await telegramState(db)) === "connected" });
}
