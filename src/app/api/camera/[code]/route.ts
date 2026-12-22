import { getDb } from "@/db/client";
import { getSignalsHandler, postSignalHandler } from "@/server/cameraLink";

type Ctx = { params: Promise<{ code: string }> };

export async function GET(req: Request, { params }: Ctx) {
  return getSignalsHandler(req, (await params).code, { db: await getDb(), now: new Date() });
}

export async function POST(req: Request, { params }: Ctx) {
  return postSignalHandler(req, (await params).code, { db: await getDb(), now: new Date() });
}
