import { getDb } from "@/db/client";
import { supplierPhoneHandler } from "@/server/imports";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return supplierPhoneHandler(req, Number(id), { db: await getDb() });
}
