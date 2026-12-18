import { after } from "next/server";
import { getDb } from "@/db/client";
import { receiveWebhookHandler, verifyWebhookHandler, whatsappConfig } from "@/server/whatsapp";
import { getOrderReader } from "@/vision";

// Meta posts every message here. No passcode: the request is checked with Meta's signature instead.
export const maxDuration = 60;

export async function GET(req: Request) {
  return verifyWebhookHandler(req, whatsappConfig());
}

export async function POST(req: Request) {
  return receiveWebhookHandler(req, {
    db: await getDb(),
    reader: getOrderReader(),
    now: new Date(),
    cfg: whatsappConfig(),
    // answer Meta first, then read the order with Gemini
    defer: (job) => after(job),
  });
}
