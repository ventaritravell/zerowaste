import { getDb } from "@/db/client";
import { generateOrdersHandler } from "@/server/writes";

export async function POST(req: Request) {
  return generateOrdersHandler(req, { db: await getDb(), now: new Date() });
}
