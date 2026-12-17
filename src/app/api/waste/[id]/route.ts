import { getDb } from "@/db/client";
import { correctWasteHandler, deleteWasteHandler } from "@/server/writes";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  return correctWasteHandler(req, Number(id), { db: await getDb(), now: new Date() });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const { id } = await params;
  return deleteWasteHandler(req, Number(id), { db: await getDb(), now: new Date() });
}
