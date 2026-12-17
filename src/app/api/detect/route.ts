import { getDb } from "@/db/client";
import { detectHandler } from "@/server/detect";
import { getVisionProvider } from "@/vision";

export const maxDuration = 30;

export async function POST(req: Request) {
  return detectHandler(req, { db: await getDb(), provider: getVisionProvider() });
}
