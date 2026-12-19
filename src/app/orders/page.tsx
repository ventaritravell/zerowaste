import { Suspense } from "react";
import { connection } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { ingredients, orders, suppliers } from "@/db/schema";
import { getForecast, getPastOrders } from "@/db/queries";
import { currentRestaurant } from "@/server/restaurant";
import { shiftWeek } from "@/domain/week";
import { fmtQty } from "@/domain/forecast";
import { fmtEur, fmtKg } from "@/domain/format";
import { KitchenNav } from "@/components/KitchenNav";
import { PageIntro } from "@/components/PageIntro";
import { FoodIcon } from "@/components/FoodIcon";
import { PageLoading } from "@/components/PageLoading";
import { Card, Pill, StatTile } from "@/components/ui";
import { OrderPanel, type OrderView } from "./OrderPanel";
import { PastOrders } from "./PastOrders";
import { WhatsappChat } from "./WhatsappChat";
import { supplierLinks, telegramState } from "@/server/telegram";
import { getIncomingOrders } from "@/server/incoming";

/** Where the order is: four steps joined by dotted lines. */
function Tracker({ steps }: { steps: { label: string; done: boolean }[] }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs sm:flex-nowrap sm:gap-2 sm:text-sm">
      {steps.map((st, i) => (
        <li key={st.label} className="flex items-center gap-2 sm:flex-1 sm:last:flex-none">
          <span className="flex shrink-0 items-center gap-2">
            <span
              aria-hidden
              className={`grid size-6 place-items-center rounded-full text-[11px] font-bold ${st.done ? "bg-basil text-white" : "border-2 border-ink/25 text-transparent"}`}
            >
              ✓
            </span>
            <span className={st.done ? "font-medium" : "text-ink-soft"}>
              {st.label}
              <span className="sr-only">{st.done ? " (done)" : " (to do)"}</span>
            </span>
          </span>
          {i < steps.length - 1 && <span aria-hidden className="hidden h-0 min-w-4 flex-1 border-t-2 border-dotted border-ink/20 sm:block" />}
        </li>
      ))}
    </ol>
  );
}

function changePill(change: number, rotate: boolean) {
  if (Math.abs(change) < 0.05) return rotate ? <Pill tone="amber">Oldest box first</Pill> : <Pill tone="grey">Same</Pill>;
  return change < 0 ? <Pill tone="green">{Math.round(-change * 100)}% less</Pill> : <Pill tone="red">{Math.round(change * 100)}% more</Pill>;
}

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
  const [tgState, tgLinks, incoming] = await Promise.all([telegramState(db, rest.slug), supplierLinks(db, rest.slug), getIncomingOrders(db, rest.id, now)]);
  const wasteRate = Object.fromEntries(forecast.map((f) => [f.ingredientId, f.wasteRate]));
  const telegram = { connected: tgState === "connected", links: Object.fromEntries(tgLinks.map((l) => [l.id, { link: l.link, linked: l.linked }])) };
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
  const cost = (kg: (f: (typeof forecast)[number]) => number) => forecast.reduce((s, f) => s + kg(f) * (price.get(f.ingredientId) ?? 0), 0);
  const nextCost = cost((f) => f.nextKg);
  // litres of milk count as kilos, as everywhere in the waste maths
  const nextKg = forecast.reduce((s, f) => s + f.nextKg, 0);
  const kgDiff = nextKg - forecast.reduce((s, f) => s + f.usualKg, 0);
  const binnedKg = binned.reduce((s, b) => s + b.wastedKg, 0);

  const row = (f: (typeof changed)[number]) => (
    <li key={f.ingredientId} className="border-b border-ink/8 last:border-0">
      <details className="group">
        <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-3 sm:grid-cols-[minmax(0,1fr)_5rem_5rem_8.5rem_3.5rem] [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 items-center gap-2.5 font-semibold">
            <FoodIcon name={f.name} size={30} />
            <span className="truncate">{f.name}</span>
          </span>
          <span className="hidden text-right text-sm text-ink-soft tabular-nums sm:block">{fmtQty(f.usualKg, f.unit)}</span>
          <span className="hidden text-right font-bold tabular-nums sm:block">{fmtQty(f.nextKg, f.unit)}</span>
          <span className="col-span-2 flex items-center gap-2 sm:hidden">
            <span className="text-sm text-ink-soft tabular-nums">
              {fmtQty(f.usualKg, f.unit)} → <b className="text-ink">{fmtQty(f.nextKg, f.unit)}</b>
            </span>
          </span>
          <span className="col-start-2 row-start-1 justify-self-end sm:col-auto sm:row-auto">{changePill(f.change, f.rotate)}</span>
          <span className="hidden text-right text-sm font-semibold text-basil sm:block">
            <span className="group-open:hidden">Why?</span>
            <span className="hidden group-open:inline">Hide</span>
          </span>
        </summary>
        <ul className="mb-3 space-y-1 rounded-2xl bg-row px-4 py-3 text-sm">
          {f.reasons.map((r) => (
            <li key={r}>• {r}</li>
          ))}
        </ul>
      </details>
    </li>
  );

  return (
    <>
      <KitchenNav restaurant={rest.name} active="/orders" badgeHref={`/badge/${rest.slug}`} />
      <main className="mx-auto max-w-[84rem] space-y-6 px-4 py-6 lg:px-8 lg:py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <PageIntro picture="/food/shopping-cart.png" title="Orders">
            Next week&apos;s supplier order, worked out from what you used and what went in the bin.
          </PageIntro>
          <a href="#send" className="rounded-full bg-lime px-6 py-3 font-bold text-ink shadow-sm hover:brightness-95">
            {initial.length ? "Review & send →" : "Make the order →"}
          </a>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
          <StatTile tone="dark" icon="delivery-truck" label="Next order arrives" value={monday} note="Order by the day before" />
          <StatTile
            icon="package"
            label="Products changing"
            value={amountChanges.length}
            note={amountChanges.length ? `of ${forecast.length} you usually buy` : "Same as usual"}
          />
          <StatTile
            icon="shopping-cart"
            label="Food ordered"
            value={fmtKg(nextKg)}
            note={
              Math.abs(kgDiff) < 0.5
                ? `About the same as usual · ${fmtEur(nextCost)}`
                : `${fmtKg(Math.abs(kgDiff))} ${kgDiff < 0 ? "less" : "more"} than usual · ${fmtEur(nextCost)}`
            }
          />
          <StatTile
            icon="wastebasket"
            label="Binned, last 4 weeks"
            value={fmtKg(binnedKg)}
            note={binned[0] ? `Most: ${binned[0].name} · ${fmtEur(binned.reduce((s, b) => s + b.eur, 0))}` : "Nothing logged yet"}
          />
        </div>

        <div className="rounded-[1.5rem] bg-white px-5 py-4 shadow-sm">
          <Tracker
            steps={[
              { label: "Past orders", done: past.length > 0 },
              { label: "Bin camera", done: binned.length > 0 },
              { label: "Prediction", done: forecast.length > 0 },
              { label: "Sent to supplier", done: anySent },
            ]}
          />
        </div>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-6">
            <Card
              id="changes"
              title="What changes"
              info="Next week = what you really used lately (bought minus binned), a little extra where you ran out, rounded to whole packs. Click a row to see why."
            >
              <div className="hidden grid-cols-[minmax(0,1fr)_5rem_5rem_8.5rem_3.5rem] gap-x-3 border-b border-ink/8 pb-2 text-xs font-medium text-ink-soft sm:grid">
                <span>Product</span>
                <span className="text-right">Last time</span>
                <span className="text-right">Next week</span>
                <span className="text-right">Change</span>
                <span />
              </div>
              {moving.length ? <ul>{moving.map(row)}</ul> : <p className="py-3 text-sm text-ink-soft">Nothing changes this week.</p>}
              {steady.length > 0 && (
                <details className="group/steady mt-3">
                  <summary className="cursor-pointer list-none rounded-full bg-row px-4 py-2 text-sm font-medium text-ink-soft hover:text-ink [&::-webkit-details-marker]:hidden">
                    <span className="group-open/steady:hidden">Show {steady.length} products that stay the same</span>
                    <span className="hidden group-open/steady:inline">Hide the ones that stay the same</span>
                  </summary>
                  <ul className="mt-1">{steady.map(row)}</ul>
                </details>
              )}
            </Card>

            <div id="send" className="scroll-mt-20">
              <Card id="send-h" title="Orders to send" info={`One order per distributor, for ${monday}. Check the amounts, then send it on Telegram.`}>
                <OrderPanel restaurantName={rest.name} initial={initial} prices={Object.fromEntries(price)} telegram={telegram} incoming={incoming} wasteRate={wasteRate} />
              </Card>
            </div>
          </div>

          <div className="min-w-0 space-y-6">
            <WhatsappChat suppliers={supList} />

            <Card id="binned" title="Thrown away, last 4 weeks" info="The share of what you bought that went in the bin, per product, in kilos and what that food cost.">
              {binned.length ? (
                <ul className="space-y-3">
                  {binned.map((b) => (
                    <li key={b.ingredientId} className="flex items-center gap-3 text-sm">
                      <FoodIcon name={b.name} size={26} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-3">
                          <span className="truncate font-medium">{b.name}</span>
                          <span className="text-xs text-ink-soft tabular-nums">
                            <b className="text-ink">{Math.round(b.wasteRate * 100)}%</b> · {fmtKg(b.wastedKg)} · {fmtEur(b.eur)}
                          </span>
                        </span>
                        <span className="mt-1 block h-2 overflow-hidden rounded-full bg-row" aria-hidden>
                          <span
                            className={`block h-full rounded-full ${b.wasteRate >= 0.15 ? "bg-tomato" : "bg-basil"}`}
                            style={{ width: `${Math.max(4, (b.wasteRate / worst) * 100)}%` }}
                          />
                        </span>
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
