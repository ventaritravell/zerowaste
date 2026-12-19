import { after } from "next/server";
import { getDb } from "@/db/client";
import { isAuthorized, unauthorized } from "@/lib/auth";
import { pullTelegramUpdates } from "@/server/telegram";
import { getOrderReader } from "@/vision";

// On a laptop Telegram can't reach the app, so the open page asks for new messages every few seconds.
export async function POST(req: Request) {
  if (!(await isAuthorized(req))) return unauthorized();
  const got = await pullTelegramUpdates(await getDb(), { reader: getOrderReader(), now: new Date(), defer: (job) => after(job) });
  return Response.json({ got });
}
