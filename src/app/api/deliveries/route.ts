import { getDb } from "@/db/client";
import { deliveryHandler } from "@/server/writes";

export async function POST(req: Request) {
  return deliveryHandler(req, { db: await getDb(), now: new Date() });
}
