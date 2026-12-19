import { getDb } from "@/db/client";
import { sendHandler } from "@/server/whatsapp";
import { resolveWhatsappConfig } from "@/server/whatsappAccount";

export async function POST(req: Request) {
  const db = await getDb();
  // the shop's own number if it connected one on the Connect WhatsApp page
  return sendHandler(req, { db, now: new Date(), cfg: await resolveWhatsappConfig(db) });
}
