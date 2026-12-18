import { Suspense } from "react";
import { connection } from "next/server";
import { PageLoading } from "@/components/PageLoading";
import { getDb } from "@/db/client";
import { getRecentDeliveries } from "@/db/queries";
import { currentRestaurant, restaurantIngredients } from "@/server/restaurant";
import { fmtEur } from "@/domain/format";
import { fmtQty } from "@/domain/forecast";
import { KitchenNav } from "@/components/KitchenNav";
import { DeliveryForm } from "./DeliveryForm";

const SOURCE: Record<string, string> = { seed: "Invoice", manual: "Recorded by hand", order: "From an accepted order", import: "From WhatsApp / Makro" };

type Row = Awaited<ReturnType<typeof getRecentDeliveries>>[number];
type Group = { key: string; date: Date; source: string; upcoming: boolean; rows: Row[]; total: number };

const dayLabel = (d: Date, long = false) =>
  d.toLocaleDateString("en-GB", { timeZone: "Europe/Madrid", weekday: long ? "long" : "short", day: "numeric", month: long ? "long" : "short" });

/** One card per day and source: that's how a delivery actually arrives. */
function groupRows(rows: Row[]): Group[] {
  const map = new Map<string, Group>();
  for (const r of rows) {
    const key = `${r.deliveredAt.toISOString().slice(0, 10)}|${r.source}`;
    const g = map.get(key) ?? { key, date: r.deliveredAt, source: r.source, upcoming: !!r.upcoming, rows: [], total: 0 };
    g.rows.push(r);
    g.total += Number(r.cost);
    map.set(key, g);
  }
  return [...map.values()];
}

const qty = (r: Row) => fmtQty(Math.round(r.kg * 10) / 10, r.unit);

async function DeliveriesPageContent() {
  await connection();
  const db = await getDb();
  const rest = await currentRestaurant(db);
  if (!rest) return <p className="p-10">No restaurant found. Run <code>npm run db:seed</code>.</p>;
  const [catalog, rows] = await Promise.all([restaurantIngredients(db, rest.id), getRecentDeliveries(db, rest.id, 60)]);
  const groups = groupRows(rows);
  const upcoming = groups.filter((g) => g.upcoming).sort((x, y) => x.date.getTime() - y.date.getTime());
  const next = upcoming[0];
  const earlier = groups.filter((g) => g !== next);

  return (
    <>
      <KitchenNav restaurant={rest.name} active="/deliveries" badgeHref={`/badge/${rest.slug}`} />
      <main className="mx-auto grid max-w-[90rem] items-start gap-6 px-4 py-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:px-6">
        <div className="min-w-0 space-y-6">
          <section aria-label="Next delivery" className="rounded-[2rem] bg-ink p-6 text-white lg:p-8">
            {next ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-sm text-white/60">Next delivery</p>
                    <h1 className="mt-1 font-display text-4xl font-extrabold lg:text-5xl">{dayLabel(next.date, true)}</h1>
                  </div>
                  <span className="rounded-full bg-lime px-3 py-1 text-sm font-semibold text-ink">{SOURCE[next.source]}</span>
                </div>
                <ul className="mt-5 flex flex-wrap gap-2">
                  {next.rows.map((r) => (
                    <li key={r.id} className="rounded-full bg-white/10 px-3.5 py-1.5 text-sm">
                      {r.name} <span className="font-semibold text-lime">{qty(r)}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-white/5 px-4 py-3 text-sm">
                  <ol className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-2 sm:flex-nowrap sm:gap-2">
                    {[
                      { label: "Ordered", done: true },
                      { label: "Confirmed", done: true },
                      { label: `Arrives ${dayLabel(next.date)}`, done: false },
                    ].map((st, i, all) => (
                      <li key={st.label} className="flex items-center gap-2 sm:flex-1 sm:last:flex-none">
                        <span
                          aria-hidden
                          className={`grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-bold ${st.done ? "bg-lime text-ink" : "border-2 border-white/40 text-transparent"}`}
                        >
                          ✓
                        </span>
                        <span className={st.done ? "" : "text-white/60"}>{st.label}</span>
                        {i < all.length - 1 && <span aria-hidden className="hidden h-0 min-w-4 flex-1 border-t-2 border-dotted border-white/30 sm:block" />}
                      </li>
                    ))}
                  </ol>
                  <span className="font-mono text-white/70">{fmtEur(next.total)}</span>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm text-white/60">Next delivery</p>
                <h1 className="mt-1 font-display text-4xl font-extrabold">Nothing booked yet</h1>
                <p className="mt-2 text-white/70">
                  Accept next week&apos;s order on{" "}
                  <a href="/orders" className="font-semibold text-lime underline underline-offset-4">
                    Supplier orders
                  </a>{" "}
                  and it shows up here.
                </p>
              </>
            )}
          </section>

          <section aria-labelledby="earlier-h">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <h2 id="earlier-h" className="font-display text-2xl font-extrabold">
                Earlier deliveries
              </h2>
              <p className="text-sm text-ink-soft">Waste rates and next orders are worked out against these.</p>
            </div>
            {earlier.length ? (
              <ul className="mt-4 grid items-start gap-4 md:grid-cols-2 2xl:grid-cols-3">
                {earlier.map((g) => (
                  <li key={g.key} className="rounded-[1.5rem] bg-white p-5 shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-display text-lg font-extrabold">{dayLabel(g.date)}</p>
                        <p className="text-xs text-ink-soft">
                          {g.rows.length} product{g.rows.length > 1 ? "s" : ""} · {fmtEur(g.total)}
                        </p>
                      </div>
                      <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${g.upcoming ? "bg-lime text-ink" : "bg-row text-ink-soft"}`}>
                        {g.upcoming ? "Booked" : SOURCE[g.source]}
                      </span>
                    </div>
                    <ul className="mt-3 flex flex-wrap gap-1.5">
                      {g.rows.map((r) => (
                        <li key={r.id} className="rounded-full bg-row px-2.5 py-1 text-xs">
                          {r.name} <span className="font-mono font-semibold">{qty(r)}</span>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-sm text-ink-soft">No deliveries yet. Record one on the right, or import past orders on Supplier orders.</p>
            )}
          </section>
        </div>

        <aside className="lg:sticky lg:top-22">
          <DeliveryForm catalog={catalog.map((c) => ({ id: c.id, name: c.name, unit: c.unit }))} />
        </aside>
      </main>
    </>
  );
}

export default function DeliveriesPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <DeliveriesPageContent />
    </Suspense>
  );
}
