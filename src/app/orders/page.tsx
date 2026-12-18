import { Suspense } from "react";
import { connection } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { orders, suppliers } from "@/db/schema";
import { currentRestaurant } from "@/server/restaurant";
import { shiftWeek } from "@/domain/week";
import { KitchenNav } from "@/components/KitchenNav";
import { PageLoading } from "@/components/PageLoading";
import { OrderPanel, type OrderView } from "./OrderPanel";

async function OrdersContent() {
  await connection();
  const db = await getDb();
  const rest = await currentRestaurant(db);
  if (!rest) return <p className="p-10">No restaurant found. Run <code>npm run db:seed</code>.</p>;
  const nextWeek = shiftWeek(new Date(), 1);
  const rows = await db
    .select({ order: orders, supplier: suppliers })
    .from(orders)
    .innerJoin(suppliers, eq(suppliers.id, orders.supplierId))
    .where(and(eq(orders.restaurantId, rest.id), eq(orders.weekStart, nextWeek)));
  const initial: OrderView[] = rows.map(({ order, supplier }) => ({
    id: order.id,
    status: order.status,
    weekStart: order.weekStart.toISOString(),
    lines: order.lines,
    supplier: { name: supplier.name, email: supplier.email },
  }));

  return (
    <>
      <KitchenNav restaurant={rest.name} active="/orders" badgeHref={`/badge/${rest.slug}`} />
      <main className="mx-auto max-w-5xl px-5 py-8">
        <h1 className="font-display text-4xl font-extrabold uppercase">Supplier orders</h1>
        <p className="mt-1 max-w-2xl text-ink-soft">
          Next week&apos;s order, cut by what went in the bin over the last 7 days. An ingredient that was 30% wasted is ordered 30%
          lighter (never more than half), rounded up to the supplier&apos;s pack size.
        </p>
        <OrderPanel restaurantName={rest.name} initial={initial} />
      </main>
    </>
  );
}

export default function OrdersPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <OrdersContent />
    </Suspense>
  );
}
