import type { Db } from "@/db/client";
import { seed } from "@/db/seed";

/**
 * Rolls the public demo forward once a day (Vercel cron, see vercel.json): re-creates the demo
 * restaurant relative to `now` so its weeks, deliveries and bin logs stay current while judges look.
 * Closed unless CRON_SECRET is set; Vercel sends it as a bearer token.
 */
export async function cronReseedHandler(req: Request, { db, now }: { db: Db; now: Date }): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  await seed(db, now);
  return Response.json({ ok: true, seededAt: now.toISOString() });
}
