import { getDb } from "@/db/client";
import { readOrdersHandler } from "@/server/imports";
import { getOrderReader } from "@/vision";

// reading a month of chat or a long invoice can take a while
export const maxDuration = 60;

export async function POST(req: Request) {
  return readOrdersHandler(req, { db: await getDb(), now: new Date(), reader: getOrderReader() });
}
