import { getDb } from "@/db/client";
import { connectionHandler } from "@/server/whatsappAccount";

// connect the shop's own WhatsApp number, skip it for now, or disconnect it
export async function POST(req: Request) {
  return connectionHandler(req, { db: await getDb() });
}
