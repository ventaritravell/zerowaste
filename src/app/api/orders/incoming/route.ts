import { getDb } from "@/db/client";
import { adjustIncomingHandler } from "@/server/incoming";

// books the adjusted amounts of a supplier's upcoming order, after the change went to them
export async function POST(req: Request) {
  return adjustIncomingHandler(req, { db: await getDb(), now: new Date() });
}
