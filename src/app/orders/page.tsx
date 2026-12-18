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

function Card({ id, title, lead, children, className = "" }: { id?: string; title: string; lead?: string; children: React.ReactNode; className?: string }) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-h` : undefined} className={`scroll-mt-20 rounded-[1.75rem] bg-white p-5 shadow-sm ${className}`}>
      <h2 id={id ? `${id}-h` : undefined} className="font-display text-xl font-extrabold">
        {title}
      </h2>
      {lead && <p className="mt-0.5 text-sm text-ink-soft">{lead}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** GoDash-style tracker: done steps are filled circles joined by dotted lines. */
function Tracker({ steps }: { steps: { label: string; done: boolean }[] }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs sm:flex-nowrap sm:gap-2 sm:text-sm">
      {steps.map((st, i) => (
        <li key={st.label} className="flex items-center gap-2 sm:flex-1 sm:last:flex-none">
          <span className="flex shrink-0 items-center gap-2">
            <span
              aria-hidden
              className={`grid size-6 place-items-center rounded-full text-[11px] font-bold ${st.done ? "bg-lime text-ink" : "border-2 border-white/40 text-transparent"}`}
            >
              ✓
            </span>
            <span className={st.done ? "text-white" : "text-white/55"}>
              {st.label}
              <span className="sr-only">{st.done ? " (done)" : " (to do)"}</span>
            </span>
          </span>
          {i < steps.length - 1 && <span aria-hidden className="hidden h-0 min-w-4 flex-1 border-t-2 border-dotted border-white/30 sm:block" />}
        </li>
      ))}
    </ol>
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

  const moving = changed.filter((f) => Math.abs(f.change) >= 0.05 || f.rotate);
  const steady = changed.filter((f) => !moving.includes(f));
  const amountChanges = moving.filter((f) => Math.abs(f.change) >= 0.05);
  const anySent = initial.some((o) => o.status === "accepted");
  const monday = nextWeek.toLocaleDateString("en-GB", { timeZone: "Europe/Madrid", weekday: "short", day: "numeric", month: "short" });
  const supList = sups.map((s) => ({ id: s.id, name: s.name }));

  const row = (f: (typeof changed)[number]) => {
    const chip = f.rotate && Math.abs(f.change) < 0.05 ? { text: "same amount · use oldest first", cls: "bg-[#fff1c7] text-[#8a5a00]" } : changeChip(f.change);
    return (
      <li key={f.ingredientId} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-0.5 border-b border-steel-dark/60 py-3 last:border-0 sm:grid-cols-[10rem_1fr_auto]">
        <span className="font-semibold">{f.name}</span>
        <span className="row-start-2 text-xs text-ink-soft sm:row-start-auto sm:text-sm">{f.reasons.join(" · ")}</span>
        <span className="row-span-2 flex flex-wrap items-center justify-end gap-x-2 gap-y-1 justify-self-end sm:row-span-1">
          <span className="font-mono text-sm text-ink-soft line-through decoration-ink-soft/40">{fmtQty(f.usualKg, f.unit)}</span>
          <span aria-hidden className="text-ink-soft">→</span>
          <span className="font-mono text-base font-bold">{fmtQty(f.nextKg, f.unit)}</span>
          <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${chip.cls}`}>{chip.text}</span>
        </span>
      </li>
    );
  };

  return (
    <>
      <KitchenNav restaurant={rest.name} active="/orders" badgeHref={`/badge/${rest.slug}`} />
      <main className="mx-auto max-w-[90rem] px-4 py-6 lg:px-6">
        {/* the one thing to do on this page */}
        <section aria-label="Next order" className="rounded-[2rem] bg-ink p-6 text-white lg:p-8">
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div>
              <p className="text-sm text-white/60">Next order · arrives {monday}</p>
              <h1 className="mt-1 font-display text-4xl font-extrabold lg:text-5xl">
                {amountChanges.length ? `${amountChanges.length} product${amountChanges.length > 1 ? "s" : ""} change` : "Same as usual"}
              </h1>
              <p className="mt-2 max-w-xl text-white/70">
                Worked out from your last 4 weeks of orders and what the bin camera saw thrown away.
              </p>
            </div>
            <a
              href="#send"
              className="rounded-full bg-lime px-7 py-3.5 font-display text-lg font-black uppercase tracking-wide text-ink shadow hover:brightness-95"
            >
              {initial.length ? "Review & send →" : "Make the order →"}
            </a>
          </div>
          {moving.length > 0 && (
            <ul className="mt-6 flex flex-wrap gap-2">
              {amountChanges.slice(0, 5).map((f) => (
                <li key={f.ingredientId} className="rounded-full bg-white/10 px-3.5 py-1.5 text-sm">
                  {f.name}{" "}
                  <span className={f.change < 0 ? "font-semibold text-lime" : "font-semibold text-[#ffb3a3]"}>
                    {fmtQty(f.usualKg, f.unit)} → {fmtQty(f.nextKg, f.unit)}
                  </span>
                </li>
              ))}
              {moving
                .filter((f) => f.rotate)
                .map((f) => (
                  <li key={`rot-${f.ingredientId}`} className="rounded-full bg-[#fff1c7] px-3.5 py-1.5 text-sm text-[#5c3b00]">
                    {f.name}: use the oldest box first
                  </li>
                ))}
            </ul>
          )}
          <div className="mt-7 rounded-2xl bg-white/5 px-4 py-3">
            <Tracker
              steps={[
                { label: "Past orders", done: past.length > 0 },
                { label: "Bin camera", done: binned.length > 0 },
                { label: "Prediction", done: forecast.length > 0 },
                { label: "Sent to supplier", done: anySent },
              ]}
            />
          </div>
        </section>

        <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-6">
            <Card title="What changes and why" lead="Next week = what you really used lately (bought − binned), a little extra where you ran out, in whole packs.">
              {moving.length ? <ul>{moving.map(row)}</ul> : <p className="text-sm text-ink-soft">Nothing changes this week.</p>}
              {steady.length > 0 && (
                <details className="group mt-2">
                  <summary className="cursor-pointer list-none rounded-full bg-row px-4 py-2 text-sm font-medium text-ink-soft hover:text-ink">
                    <span className="group-open:hidden">▸ Show {steady.length} products that stay the same</span>
                    <span className="hidden group-open:inline">▾ Hide the ones that stay the same</span>
                  </summary>
                  <ul className="mt-1">{steady.map(row)}</ul>
                </details>
              )}
            </Card>

            <Card id="send" title="Orders to send" lead={`One order per distributor for ${monday}. Check it, then send it on WhatsApp.`}>
              <OrderPanel restaurantName={rest.name} initial={initial} whatsappApi={!!(whatsappConfig().token && whatsappConfig().phoneNumberId)} />
            </Card>
          </div>

          <div className="min-w-0 space-y-6">
            <WhatsappChat suppliers={supList} />

            <Card title="Thrown away, last 4 weeks" lead="As a share of what you bought.">
              {binned.length ? (
                <ul className="space-y-3">
                  {binned.map((b) => (
                    <li key={b.ingredientId} className="text-sm">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="font-medium">{b.name}</span>
                        <span className="font-mono text-xs text-ink-soft">
                          {Math.round(b.wasteRate * 100)}% · {fmtQty(Math.round(b.wastedKg * 10) / 10, b.unit)} · {fmtEur(b.eur)}
                        </span>
                      </div>
                      <span className="mt-1 block h-2.5 overflow-hidden rounded-full bg-steel" aria-hidden>
                        <span
                          className={`block h-full rounded-full ${b.wasteRate >= 0.15 ? "bg-tomato" : "bg-basil"}`}
                          style={{ width: `${Math.max(4, (b.wasteRate / worst) * 100)}%` }}
                        />
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-soft">Nothing logged yet. Throws recorded on the bin camera show up here.</p>
              )}
            </Card>

            <PastOrders suppliers={supList} past={past} />
          </div>
        </div>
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
