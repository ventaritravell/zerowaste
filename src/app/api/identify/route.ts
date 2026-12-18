import { getDb } from "@/db/client";
import { isAuthorized, unauthorized } from "@/lib/auth";
import { identifyHandler } from "@/server/identify";
import { getVisionProvider } from "@/vision";

export const maxDuration = 20;

export async function POST(req: Request) {
  if (!(await isAuthorized(req))) return unauthorized();
  return identifyHandler(req, { db: await getDb(), provider: getVisionProvider() });
}
