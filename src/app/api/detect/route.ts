import { getDb } from "@/db/client";
import { isAuthorized, unauthorized } from "@/lib/auth";
import { detectHandler } from "@/server/detect";
import { getVisionProvider } from "@/vision";

export const maxDuration = 30;

export async function POST(req: Request) {
  if (!(await isAuthorized(req))) return unauthorized();
  return detectHandler(req, { db: await getDb(), provider: getVisionProvider() });
}
