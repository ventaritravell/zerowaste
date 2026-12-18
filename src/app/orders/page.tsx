import { Suspense } from "react";
import { connection } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { ingredients, orders, suppliers } from "@/db/schema";
import { getForecast, getPastOrders } from "@/db/queries";
import { currentRestaurant } from "@/server/restaurant";
import { shiftWeek } from "@/domain/week";
import { fmtQty } from "@/domain/forecast";
import { fmtEur } from "@/domain/format";
import { KitchenNav } from "@/components/KitchenNav";
import { PageLoading } from "@/components/PageLoading";
import { OrderPanel, type OrderView } from "./OrderPanel";
import { PastOrders } from "./PastOrders";
import { WhatsappChat } from "./WhatsappChat";
import { whatsappConfig } from "@/server/whatsapp";

function Step({ n, title, lead, children }: { n: number; title: string; lead: string; children: React.ReactNode }) {
  return (
    <section className="mt-12" aria-labelledby={`step-${n}`}>
      <div className="flex items-baseline gap-3">
        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-ink font-display text-lg font-black text-lime">
          {n}
        </span>
        <div>
          <h2 id={`step-${n}`} className="font-display text-2xl font-extrabold uppercase tracking-wide">
            {title}
          </h2>
          <p className="max-w-2xl text-sm text-ink-soft">{lead}</p>
        </div>
      </div>
      <div className="mt-5">{children}</div>
    </section>
  );
}

const changeChip = (c: number) =>
  Math.abs(c) < 0.05
    ? { text: "same", cls: "bg-steel text-ink-soft" }
    : c < 0
      ? { text: `↓ ${Math.round(-c * 100)}% less`, cls: "bg-lime-soft text-basil" }
      : { text: `↑ ${Math.round(c * 100)}% more`, cls: "bg-tomato-soft text-tomato" };

async function OrdersContent() {
  await connection();
  const db = await getDb();
  const rest = await currentRestaurant(db);
  if (!rest) return <p className="p-10">No restaurant found. Run <code>npm run db:seed</code>.</p>;
  const now = new Date();
  const nextWeek = shiftWeek(now, 1);
  const [sups, past, forecast, ings, rows] = await Promise.all([
    db.select().from(suppliers).where(eq(suppliers.restaurantId, rest.id)).orderBy(asc(suppliers.name)),
    getPastOrders(db, rest.id, now),
    getForecast(db, rest.id, now),
    db.select().from(ingredients).where(eq(ingredients.restaurantId, rest.id)),
    db
      .select({ order: orders, supplier: suppliers })
      .from(orders)
      .innerJoin(suppliers, eq(suppliers.id, orders.supplierId))
      .where(and(eq(orders.restaurantId, rest.id), eq(orders.weekStart, nextWeek))),
  ]);
  const price = new Map(ings.map((i) => [i.id, i.pricePerKg]));
  const initial: OrderView[] = rows.map(({ order, supplier }) => ({
    id: order.id,
    status: order.status,
    weekStart: order.weekStart.toISOString(),
    lines: order.lines,
    supplier: { id: supplier.id, name: supplier.name, email: supplier.email, phone: supplier.phone },
  }));

  const binned = forecast
    .filter((f) => f.wastedKg > 0)
    .map((f) => ({ ...f, eur: f.wastedKg * (price.get(f.ingredientId) ?? 0) }))
    .sort((a, b) => b.wasteRate - a.wasteRate)
    .slice(0, 6);
  const worst = Math.max(...binned.map((b) => b.wasteRate), 0.01);
  const changed = [...forecast].sort((a, b) => Math.abs(b.change) - Math.abs(a.change));

  return (
    <>
      <KitchenNav restaurant={rest.name} active="/orders" badgeHref={`/badge/${rest.slug}`} />
      <main className="mx-auto max-w-5xl px-5 py-8">
        <h1 className="font-display text-4xl font-extrabold uppercase">Supplier orders</h1>
        <p className="mt-1 max-w-2xl text-ink-soft">
          Your past month of orders, what the bin camera saw go to waste, and next week&apos;s order worked out from both, ready to send
          to your distributor on WhatsApp.
        </p>

        <Step n={1} title="Past orders" lead="Last 4 weeks of deliveries. Add more from a WhatsApp chat with your distributor or a Makro ticket.">
          <WhatsappChat suppliers={sups.map((s) => ({ id: s.id, name: s.name }))} />
          <PastOrders suppliers={sups.map((s) => ({ id: s.id, name: s.name }))} past={past} />
        </Step>

        <Step n={2} title="Bin camera" lead="What went in the bin over the same 4 weeks, as a share of what you bought.">
          {binned.length ? (
            <ul className="ticket space-y-2 rounded-md px-5 py-4">
              {binned.map((b) => (
                <li key={b.ingredientId} className="grid grid-cols-[6rem_1fr] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[9rem_1fr_11rem]">
                  <span className="font-medium">{b.name}</span>
                  <span className="h-3 overflow-hidden rounded-full bg-steel" aria-hidden>
                    <span
                      className={`block h-full rounded-full ${b.wasteRate >= 0.15 ? "bg-tomato" : "bg-basil"}`}
                      style={{ width: `${Math.max(4, (b.wasteRate / worst) * 100)}%` }}
                    />
                  </span>
                  <span className="col-start-2 font-mono text-xs text-ink-soft sm:col-start-auto sm:text-right">
                    {Math.round(b.wasteRate * 100)}% binned · {fmtQty(Math.round(b.wastedKg * 10) / 10, b.unit)} · {fmtEur(b.eur)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-soft">Nothing logged yet. Throws recorded on the bin camera show up here.</p>
          )}
        </Step>

        <Step n={3} title="Prediction" lead="Next week = what you really used lately (bought − binned), plus a little extra where you ran out, in whole packs.">
          <div className="ticket overflow-x-auto rounded-md px-5 py-3">
            <table className="w-full min-w-[36rem] text-sm">
              <thead className="text-left text-xs uppercase tracking-wider text-ink-soft">
                <tr>
                  <th className="py-2 font-medium">Product</th>
                  <th className="py-2 text-right font-medium">Usual / week</th>
                  <th className="py-2 text-right font-medium">Next week</th>
                  <th className="py-2 pl-4 font-medium">Why</th>
                </tr>
              </thead>
              <tbody>
                {changed.map((f) => {
                  const chip = changeChip(f.change);
                  return (
                    <tr key={f.ingredientId} className="border-t border-dashed border-steel-dark/70 align-top">
                      <td className="py-2 font-medium">{f.name}</td>
                      <td className="py-2 text-right font-mono">{fmtQty(f.usualKg, f.unit)}</td>
                      <td className="py-2 text-right">
                        <span className="font-mono font-semibold">{fmtQty(f.nextKg, f.unit)}</span>
                        <span className={`ml-2 inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs ${chip.cls}`}>{chip.text}</span>
                      </td>
                      <td className="py-2 pl-4 text-ink-soft">{f.reasons.join(" · ")}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Step>

        <Step n={4} title="New order" lead="One order per distributor for next Monday. Check it, then send it on WhatsApp.">
          <OrderPanel restaurantName={rest.name} initial={initial} whatsappApi={!!(whatsappConfig().token && whatsappConfig().phoneNumberId)} />
        </Step>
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
