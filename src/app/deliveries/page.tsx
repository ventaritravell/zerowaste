import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import { PageLoading } from "@/components/PageLoading";
import { getDb } from "@/db/client";
import { getRecentDeliveries } from "@/db/queries";
import { getDashboardData } from "@/server/dashboard";
import { fmtAmount, fmtEur, fmtKg } from "@/domain/format";
import { fmtQty } from "@/domain/forecast";
import { KitchenNav } from "@/components/KitchenNav";
import { FoodIcon } from "@/components/FoodIcon";
import { Pill, StatTile } from "@/components/ui";
import { DeliveryList, type ListRow } from "./DeliveryList";
import { RecordDeliveryButton } from "./RecordDeliveryButton";

const TZ = "Europe/Madrid";
const DAY = 86_400_000;
const SOURCE: Record<string, string> = { seed: "Invoice", manual: "By hand", order: "Accepted order", import: "Supplier message / ticket" };

type Row = Awaited<ReturnType<typeof getRecentDeliveries>>[number];
type Group = { key: string; date: Date; source: string; upcoming: boolean; supplier: string; phone: string | null; rows: Row[]; total: number; kg: number };

const fmtDay = (d: Date, opts: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-GB", { timeZone: TZ, ...opts });
const qty = (r: Row) => fmtQty(Math.round(r.kg * 10) / 10, r.unit);

/** One delivery = one day, one source, one supplier: that's how a van actually arrives. */
function groupRows(rows: Row[]): Group[] {
  const map = new Map<string, Group>();
  for (const r of rows) {
    const key = `${r.deliveredAt.toISOString().slice(0, 10)}-${r.source}-${r.supplierId}`;
    const g = map.get(key) ?? { key, date: r.deliveredAt, source: r.source, upcoming: !!r.upcoming, supplier: r.supplier, phone: r.supplierPhone, rows: [], total: 0, kg: 0 };
    g.rows.push(r);
    g.total += Number(r.cost);
    g.kg += Number(r.kg);
    map.set(key, g);
  }
  return [...map.values()];
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-ink-soft">{label}</p>
      <p className="truncate font-semibold">{children}</p>
    </div>
  );
}

async function DeliveriesPageContent({ searchParams }: { searchParams: Promise<{ d?: string | string[] }> }) {
  await connection();
  const db = await getDb();
  const data = await getDashboardData(db);
  if (!data) return <p className="p-10">No restaurant found. Run <code>npm run db:seed</code>.</p>;
  const { restaurant: rest, catalog, today } = data;
  const [rows, params] = await Promise.all([getRecentDeliveries(db, rest.id, 120), searchParams]);
  const groups = groupRows(rows);
  const now = new Date();
  const next = groups.filter((g) => g.upcoming).sort((x, y) => x.date.getTime() - y.date.getTime())[0];
  const wanted = typeof params.d === "string" ? params.d : null;
  const sel = groups.find((g) => g.key === wanted) ?? next ?? groups[0];
  const since = now.getTime() - 28 * DAY;
  const lastMonth = groups.filter((g) => !g.upcoming && g.date.getTime() >= since);

  // most delivered in the last 4 weeks, by amount
  const amounts = new Map<string, { name: string; unit: string; kg: number }>();
  for (const g of lastMonth)
    for (const r of g.rows) {
      const a = amounts.get(r.name) ?? { name: r.name, unit: r.unit, kg: 0 };
      a.kg += r.kg;
      amounts.set(r.name, a);
    }
  const most = [...amounts.values()].sort((a, b) => b.kg - a.kg).slice(0, 5);

  const list: ListRow[] = groups.map((g) => ({
    key: g.key,
    day: fmtDay(g.date, { day: "numeric" }),
    month: fmtDay(g.date, { month: "short" }).toUpperCase(),
    weekday: fmtDay(g.date, { weekday: "short" }),
    products: g.rows.map((r) => r.name),
    summary: g.rows.length === 1 ? `${g.rows[0].name} · ${qty(g.rows[0])}` : `${g.rows.length} products`,
    supplier: g.supplier,
    status: SOURCE[g.source] ?? g.source,
    booked: g.upcoming,
    total: fmtKg(g.kg),
  }));

  const selWeight = sel ? sel.rows.filter((r) => r.unit === "kg").reduce((s, r) => s + r.kg, 0) : 0;
  const selLitres = sel ? sel.rows.filter((r) => r.unit === "L").reduce((s, r) => s + r.kg, 0) : 0;
  const call = sel?.phone ? `tel:${sel.phone.replace(/[^\d+]/g, "")}` : null;
  const dateLine = now.toLocaleDateString("en-GB", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <>
      <KitchenNav restaurant={rest.name} active="/deliveries" badgeHref={`/badge/${rest.slug}`} />
      <main className="mx-auto max-w-[84rem] space-y-5 px-4 py-6 lg:px-8 lg:py-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-4xl font-bold">Deliveries</h1>
            <p className="text-sm text-ink-soft">Everything that arrived or is on its way. Each one counts as stock.</p>
          </div>
          <p className="hidden text-sm font-semibold sm:block">{dateLine}</p>
        </header>

        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 lg:gap-4">
              <StatTile
                tone="dark"
                icon="delivery-truck"
                label="Next delivery"
                value={next ? fmtDay(next.date, { weekday: "short", day: "numeric", month: "short" }) : "None yet"}
                note={next ? `${next.rows.length} products · ${fmtKg(next.kg)} · ${fmtEur(next.total)}` : "Accept an order to book one"}
              />
              <StatTile icon="package" label="Deliveries · 4 weeks" value={lastMonth.length} note={`${lastMonth.reduce((s, g) => s + g.rows.length, 0)} product lines`} />
              <StatTile
                icon="shopping-cart"
                label="Food in · 4 weeks"
                value={fmtKg(lastMonth.reduce((s, g) => s + g.kg, 0))}
                note={`Fresh produce and milk · ${fmtEur(lastMonth.reduce((s, g) => s + g.total, 0))}`}
              />
            </div>

            {/* the delivery you picked, in full */}
            {sel && (
              <section aria-labelledby="sel-h" className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 id="sel-h" className="flex items-baseline gap-2 font-display text-2xl font-bold">
                    <span className="text-base text-ink-soft">Deliveries /</span>
                    {fmtDay(sel.date, { weekday: "short", day: "numeric", month: "short" })}
                  </h2>
                  {sel.upcoming ? <Pill tone="lime">Booked</Pill> : <Pill tone="green">Arrived</Pill>}
                </div>

                <div className="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-[1.5rem] bg-white p-4 shadow-sm">
                  <div className="flex items-center gap-3">
                    <span aria-hidden className="grid size-11 place-items-center rounded-full bg-ink font-display text-lg font-bold text-scan">
                      {sel.supplier.charAt(0)}
                    </span>
                    <Field label="Supplier">{sel.supplier}</Field>
                  </div>
                  <Field label="Phone">{sel.phone ?? "Not added"}</Field>
                  <Field label={sel.upcoming ? "Arrives" : "Arrived"}>{fmtDay(sel.date, { day: "numeric", month: "short", year: "2-digit" })}</Field>
                  <Field label="Came from">{SOURCE[sel.source] ?? sel.source}</Field>
                  {call && (
                    <a href={call} className="ml-auto rounded-full bg-ink px-5 py-2 text-sm font-semibold text-white hover:bg-ink/90">
                      Call supplier
                    </a>
                  )}
                </div>

                <div className="grid gap-3 rounded-[1.75rem] bg-row/70 p-3 md:grid-cols-[12rem_minmax(0,1fr)_13rem]">
                  {/* picture tile: the box with what's in it */}
                  <div className="relative grid min-h-44 place-items-center overflow-hidden rounded-[1.25rem] bg-gradient-to-br from-[#262a36] to-ink">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/food/package.png" alt="" className="size-28 drop-shadow-2xl" />
                    <span className="absolute bottom-3 flex -space-x-2">
                      {sel.rows.slice(0, 4).map((r) => (
                        <span key={r.id} className="grid size-9 place-items-center rounded-full bg-white ring-2 ring-ink">
                          <FoodIcon name={r.name} size={24} />
                        </span>
                      ))}
                    </span>
                  </div>

                  <div className="min-w-0 rounded-[1.25rem] bg-white p-4">
                    <p className="font-semibold">
                      {sel.rows.length} product{sel.rows.length > 1 ? "s" : ""}
                    </p>
                    <ul className="mt-2 flex flex-wrap gap-1.5">
                      {sel.rows.map((r) => (
                        <li key={r.id} className="flex items-center gap-1.5 rounded-full bg-row py-1 pr-2.5 pl-1.5 text-xs">
                          <FoodIcon name={r.name} size={18} />
                          {r.name} <span className="font-semibold tabular-nums">{qty(r)}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-4 flex flex-wrap items-end gap-x-8 gap-y-2">
                      <div>
                        <p className="text-xs text-ink-soft">Food in this delivery</p>
                        <p className="font-display text-3xl font-bold tabular-nums">{fmtKg(sel.kg)}</p>
                        <p className="text-xs text-ink-soft tabular-nums">{fmtEur(sel.total)}</p>
                      </div>
                      <dl className="grid grid-cols-[auto_auto] gap-x-4 text-sm">
                        {selWeight > 0 && (
                          <>
                            <dt className="text-ink-soft">Weight</dt>
                            <dd className="font-semibold tabular-nums">{fmtAmount(selWeight, "kg")}</dd>
                          </>
                        )}
                        {selLitres > 0 && (
                          <>
                            <dt className="text-ink-soft">Liquids</dt>
                            <dd className="font-semibold tabular-nums">{fmtAmount(selLitres, "L")}</dd>
                          </>
                        )}
                        <dt className="text-ink-soft">Items</dt>
                        <dd className="font-semibold tabular-nums">{sel.rows.length}</dd>
                      </dl>
                    </div>
                  </div>

                  <div className="flex flex-col items-center justify-between gap-3 rounded-[1.25rem] bg-white p-4 text-center">
                    <div className="flex flex-col items-center">
                      <span aria-hidden className="grid size-16 place-items-center rounded-full bg-lime font-display text-2xl font-bold text-white">
                        {sel.supplier.charAt(0)}
                      </span>
                      <p className="mt-2 text-xs text-ink-soft">Supplier</p>
                      <p className="font-semibold">{sel.supplier}</p>
                    </div>
                    <Link href="/orders" className="w-full rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-ink/90">
                      Order again
                    </Link>
                  </div>
                </div>
              </section>
            )}

            <DeliveryList rows={list} selected={sel?.key ?? null} />
          </div>

          <aside className="min-w-0 space-y-5">
            <RecordDeliveryButton catalog={catalog.map((c) => ({ id: c.id, name: c.name, unit: c.unit }))} />

            <section aria-labelledby="most-h" className="rounded-[1.75rem] bg-white p-5 shadow-sm">
              <h2 id="most-h" className="font-display text-lg font-extrabold">
                Most delivered
              </h2>
              <p className="text-xs text-ink-soft">Last 4 weeks</p>
              <ol className="mt-3 space-y-2.5">
                {most.map((m, i) => (
                  <li key={m.name} className="flex items-center gap-3 text-sm">
                    <span className="w-5 text-xs font-semibold text-ink-soft tabular-nums">{String(i + 1).padStart(2, "0")}</span>
                    <span className="grid size-9 place-items-center rounded-full bg-row">
                      <FoodIcon name={m.name} size={24} />
                    </span>
                    <span className="min-w-0 flex-1 leading-tight">
                      <span className="block truncate font-medium">{m.name}</span>
                      <span className="text-xs text-ink-soft">
                        Delivered: <b className="text-basil">{fmtAmount(Math.round(m.kg * 10) / 10, m.unit)}</b>
                      </span>
                    </span>
                  </li>
                ))}
              </ol>
            </section>

            <section aria-labelledby="out-h" className="rounded-[1.75rem] bg-white p-5 shadow-sm">
              <h2 id="out-h" className="font-display text-lg font-extrabold">
                Running out
              </h2>
              {today.runningOut.length === 0 ? (
                <p className="mt-2 text-sm text-ink-soft">Nothing runs out before its next delivery.</p>
              ) : (
                <ul className="mt-3 divide-y divide-ink/8">
                  {today.runningOut.map((p) => (
                    <li key={p.ingredientId} className="flex items-center gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
                      <FoodIcon name={p.name} category={p.category} size={26} />
                      <span className="min-w-0 flex-1 leading-tight">
                        <span className="block font-medium">{p.name}</span>
                        <span className="text-xs text-ink-soft">
                          Usually arrives:{" "}
                          <b className="text-tomato">{p.nextDelivery ? fmtDay(p.nextDelivery, { weekday: "short", day: "numeric", month: "short" }) : "not known"}</b>
                        </span>
                      </span>
                      <span className="text-xs tabular-nums">{fmtAmount(p.stock, p.unit)} left</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </aside>
        </div>
      </main>
    </>
  );
}

export default function DeliveriesPage({ searchParams }: { searchParams: Promise<{ d?: string | string[] }> }) {
  return (
    <Suspense fallback={<PageLoading />}>
      <DeliveriesPageContent searchParams={searchParams} />
    </Suspense>
  );
}
