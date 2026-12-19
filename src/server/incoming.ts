import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { deliveries, whatsappMessages } from "@/db/schema";
import { isAuthorized, unauthorized } from "@/lib/auth";
import { matchIngredient } from "@/vision/match";
import { currentRestaurant, restaurantIngredients } from "./restaurant";

/**
 * A supplier's own order for an upcoming day, as they sent it on Telegram (already saved as a
 * booked delivery). `nowKg` is what's booked now: it differs from `theirKg` once the shop has
 * adjusted it and sent the change back.
 */
export type IncomingOrder = {
  messageId: number;
  supplierId: number;
  date: string; // YYYY-MM-DD
  lines: Array<{ ingredientId: number; name: string; unit: "kg" | "L"; theirKg: number; nowKg: number }>;
};

const madridDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Europe/Madrid" });
// the same morning time saveLines books an imported delivery at
const deliveryTime = (date: string) => new Date(`${date}T08:00:00+01:00`);

/** The latest upcoming order each supplier sent on Telegram, keyed by supplier id. */
export async function getIncomingOrders(db: Db, restaurantId: number, now: Date): Promise<Record<number, IncomingOrder>> {
  const today = madridDay(now);
  const msgs = await db
    .select()
    .from(whatsappMessages)
    .where(
      and(
        eq(whatsappMessages.restaurantId, restaurantId),
        eq(whatsappMessages.channel, "telegram"),
        eq(whatsappMessages.direction, "in"),
        eq(whatsappMessages.status, "saved"),
        gte(whatsappMessages.at, new Date(now.getTime() - 14 * 86_400_000)),
      ),
    )
    .orderBy(desc(whatsappMessages.at));
  const catalog = await restaurantIngredients(db, restaurantId);
  const out: Record<number, IncomingOrder> = {};

  for (const m of msgs) {
    if (!m.supplierId || out[m.supplierId]) continue;
    const upcoming = m.lines.filter((l) => l.date >= today);
    if (!upcoming.length) continue;
    const date = upcoming.map((l) => l.date).sort()[0];
    const day = upcoming.filter((l) => l.date === date);
    const lines = day
      .map((l) => {
        const id = l.ingredientId ?? matchIngredient(l.name, catalog, { strict: true })?.id;
        const ing = catalog.find((c) => c.id === id);
        return ing ? { ingredientId: ing.id, name: ing.name, unit: (ing.unit ?? l.unit) as "kg" | "L", theirKg: l.kg } : null;
      })
      .filter((l) => l !== null);
    if (!lines.length) continue;
    const booked = await db
      .select()
      .from(deliveries)
      .where(
        and(
          eq(deliveries.restaurantId, restaurantId),
          eq(deliveries.source, "import"),
          eq(deliveries.deliveredAt, deliveryTime(date)),
          inArray(deliveries.ingredientId, lines.map((l) => l.ingredientId)),
        ),
      );
    out[m.supplierId] = {
      messageId: m.id,
      supplierId: m.supplierId,
      date,
      lines: lines.map((l) => {
        const rows = booked.filter((b) => b.ingredientId === l.ingredientId);
        return { ...l, nowKg: rows.length ? rows.reduce((s, b) => s + b.kg, 0) : l.theirKg };
      }),
    };
  }
  return out;
}

const AdjustBody = z.object({
  supplierId: z.number().int().positive(),
  lines: z.array(z.object({ ingredientId: z.number().int().positive(), kg: z.number().positive().max(10_000) })).min(1).max(200),
});

/** POST: books the adjusted amounts for the supplier's upcoming order, once the change has gone to them. */
export async function adjustIncomingHandler(req: Request, deps: { db: Db; now: Date }): Promise<Response> {
  if (!(await isAuthorized(req))) return unauthorized();
  const parsed = AdjustBody.safeParse(await req.json().catch(() => null));
  const { db } = deps;
  const rest = await currentRestaurant(db);
  if (!parsed.success || !rest) return Response.json({ error: "bad_request" }, { status: 400 });
  const incoming = (await getIncomingOrders(db, rest.id, deps.now))[parsed.data.supplierId];
  if (!incoming) return Response.json({ error: "no_incoming_order" }, { status: 404 });

  const at = deliveryTime(incoming.date);
  let updated = 0;
  for (const l of parsed.data.lines) {
    const line = incoming.lines.find((x) => x.ingredientId === l.ingredientId);
    if (!line) continue;
    const rows = await db
      .select()
      .from(deliveries)
      .where(and(eq(deliveries.restaurantId, rest.id), eq(deliveries.source, "import"), eq(deliveries.deliveredAt, at), eq(deliveries.ingredientId, l.ingredientId)));
    if (!rows.length) continue;
    // one row carries the new amount; any duplicates from a repeated save are cleared
    await db.update(deliveries).set({ kg: l.kg }).where(eq(deliveries.id, rows[0].id));
    if (rows.length > 1) await db.delete(deliveries).where(inArray(deliveries.id, rows.slice(1).map((r) => r.id)));
    updated++;
  }
  return Response.json({ updated });
}
