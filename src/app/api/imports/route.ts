import { getDb } from "@/db/client";
import { saveImportHandler } from "@/server/imports";

export async function POST(req: Request) {
  return saveImportHandler(req, { db: await getDb(), now: new Date() });
}
