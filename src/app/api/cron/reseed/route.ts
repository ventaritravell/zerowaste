import { getDb } from "@/db/client";
import { cronReseedHandler } from "@/server/cron";

export async function GET(req: Request) {
  return cronReseedHandler(req, { db: await getDb(), now: new Date() });
}
