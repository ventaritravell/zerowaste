import { getDb } from "@/db/client";
import { sendHandler, whatsappConfig } from "@/server/whatsapp";

export async function POST(req: Request) {
  return sendHandler(req, { db: await getDb(), now: new Date(), cfg: whatsappConfig() });
}
