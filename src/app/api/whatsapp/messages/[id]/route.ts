import { getDb } from "@/db/client";
import { messageActionHandler } from "@/server/whatsapp";
import { getOrderReader } from "@/vision";

export const maxDuration = 60;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return messageActionHandler(req, Number(id), { db: await getDb(), reader: getOrderReader(), now: new Date() });
}
