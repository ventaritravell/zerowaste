import { getDb } from "@/db/client";
import { manualWasteHandler } from "@/server/writes";

export async function POST(req: Request) {
  return manualWasteHandler(req, { db: await getDb(), now: new Date() });
}
