import { getDb } from "@/db/client";
import { acceptOrderHandler } from "@/server/writes";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return acceptOrderHandler(req, Number(id), { db: await getDb(), now: new Date() });
}
