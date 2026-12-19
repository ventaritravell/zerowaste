import { after } from "next/server";
import { getDb } from "@/db/client";
import { receiveWebhookHandler, verifyWebhookHandler } from "@/server/whatsapp";
import { resolveWhatsappConfig } from "@/server/whatsappAccount";
import { getOrderReader } from "@/vision";

// Meta posts every message here. No passcode: the request is checked with Meta's signature instead.
export const maxDuration = 60;

export async function GET(req: Request) {
  return verifyWebhookHandler(req, await resolveWhatsappConfig(await getDb()));
}

export async function POST(req: Request) {
  const db = await getDb();
  return receiveWebhookHandler(req, {
    db,
    reader: getOrderReader(),
    now: new Date(),
    cfg: await resolveWhatsappConfig(db),
    // answer Meta first, then read the order with Gemini
    defer: (job) => after(job),
  });
}
