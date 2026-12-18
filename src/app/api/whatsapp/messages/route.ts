import { getDb } from "@/db/client";
import { inboxHandler } from "@/server/whatsapp";

export async function GET(req: Request) {
  return inboxHandler(req, { db: await getDb() });
}
