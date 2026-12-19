import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { ingredients, orders, suppliers } from "@/db/schema";
import { shiftWeek } from "@/domain/week";
import { supplierLinks, telegramState } from "@/server/telegram";
import { getIncomingOrders } from "@/server/incoming";
import type { OrderView, TelegramInfo } from "@/app/orders/OrderPanel";

/**
 * Next week's supplier orders and what's needed to send them: prices, the Telegram bot and each
 * supplier's link to it, and any order a supplier sent on their own. Orders and Today both show this.
 */
export async function getOrderBoard(db: Db, rest: { id: number; slug: string }, now: Date) {
  const nextWeek = shiftWeek(now, 1);
  const [ings, rows, tgState, tgLinks, incoming] = await Promise.all([
    db.select().from(ingredients).where(eq(ingredients.restaurantId, rest.id)),
    db
      .select({ order: orders, supplier: suppliers })
      .from(orders)
      .innerJoin(suppliers, eq(suppliers.id, orders.supplierId))
      .where(and(eq(orders.restaurantId, rest.id), eq(orders.weekStart, nextWeek))),
    telegramState(db, rest.slug),
    supplierLinks(db, rest.slug),
    getIncomingOrders(db, rest.id, now),
  ]);
  const prices: Record<number, number> = Object.fromEntries(ings.map((i) => [i.id, i.pricePerKg]));
  const telegram: TelegramInfo = {
    connected: tgState === "connected",
    links: Object.fromEntries(tgLinks.map((l) => [l.id, { link: l.link, linked: l.linked }])),
  };
  const initial: OrderView[] = rows.map(({ order, supplier }) => ({
    id: order.id,
    status: order.status,
    weekStart: order.weekStart.toISOString(),
    lines: order.lines,
    supplier: { id: supplier.id, name: supplier.name, email: supplier.email, phone: supplier.phone },
  }));
  return { nextWeek, ings, prices, telegram, incoming, initial };
}
