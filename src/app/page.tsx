import { Suspense } from "react";
import { connection } from "next/server";
import { PageLoading } from "@/components/PageLoading";
import { getDb } from "@/db/client";
import { getDashboardData } from "@/server/dashboard";
import { fmtEur, fmtKg, fmtPct } from "@/domain/format";
import { KitchenNav } from "@/components/KitchenNav";
import { BinLog } from "@/components/BinLog";
import { AutoRefresh } from "@/components/AutoRefresh";

const weekLabel = (d: Date, i: number, n: number) =>
  i === n - 1 ? "This week" : `w/c ${d.toLocaleDateString("en-GB", { timeZone: "Europe/Madrid", day: "numeric", month: "short" })}`;

async function DashboardContent() {
  await connection();
  const data = await getDashboardData(await getDb());
  if (!data) return <p className="p-10">No restaurant found. Run <code>npm run db:seed</code>.</p>;
  const { restaurant, series, current, baselineRate, kgAvoided, recent, perIngredient } = data;
  const target = restaurant.targetWasteRate;
  const maxRate = Math.max(target * 1.5, ...series.map((s) => s.rate ?? 0));
  const maxCost = Math.max(1, ...perIngredient.map((p) => p.wastedCost));
  const reduction =
    current.rate !== null && baselineRate ? Math.round(((baselineRate - current.rate) / baselineRate) * 100) : null;

  return (
    <>
      <KitchenNav restaurant={restaurant.name} active="/" badgeHref={`/badge/${restaurant.slug}`} />
      <AutoRefresh />
      <main className="mx-auto grid max-w-6xl gap-8 px-5 py-8 lg:grid-cols-[1fr_360px]">
        <div className="space-y-10">
          <section aria-labelledby="lost">
            <p id="lost" className="font-mono text-xs uppercase tracking-[0.2em] text-ink-soft">
              Money thrown away this week
            </p>
            <p
              key={current.wastedCost.toFixed(2)}
              className="bump font-display text-[clamp(4.5rem,12vw,9rem)] leading-[0.85] font-extrabold text-tomato tabular-nums"
            >
              {fmtEur(current.wastedCost)}
            </p>
            <p className="mt-3 font-mono text-sm text-ink-soft">
              {fmtKg(current.wastedKg)} in the bin · {fmtEur(current.purchasedCost)} bought this week
            </p>

            <dl className="mt-6 grid grid-cols-3 divide-x divide-steel-dark border-y border-steel-dark">
              <div className="py-3 pr-4">
                <dt className="text-xs text-ink-soft">Last 7 days</dt>
                <dd className={`font-display text-3xl font-bold ${current.rate !== null && current.rate <= target ? "text-basil" : "text-ink"}`}>
                  {fmtPct(current.rate)}
                </dd>
                <dd className="text-xs text-ink-soft">target {fmtPct(target)}</dd>
              </div>
              <div className="px-4 py-3">
                <dt className="text-xs text-ink-soft">Since week 1</dt>
                <dd className="font-display text-3xl font-bold">
                  {reduction === null ? "—" : `${reduction > 0 ? "−" : "+"}${Math.abs(reduction)}%`}
                </dd>
                <dd className="text-xs text-ink-soft">waste rate, from {fmtPct(baselineRate)}</dd>
              </div>
              <div className="py-3 pl-4">
                <dt className="text-xs text-ink-soft">Not ordered</dt>
                <dd className="font-display text-3xl font-bold text-basil">{fmtKg(kgAvoided)}</dd>
                <dd className="text-xs text-ink-soft">cut from supplier orders</dd>
              </div>
            </dl>
          </section>

          <section aria-labelledby="weeks">
            <h2 id="weeks" className="font-display text-2xl font-bold uppercase tracking-wide">
              Waste rate by week
            </h2>
            <p className="text-sm text-ink-soft">€ thrown away ÷ € bought. This week&apos;s bar covers the last 7 days.</p>
            <div className="relative mt-6 flex h-48 items-end gap-6 border-b border-ink/30 pl-1">
              <div
                className="absolute inset-x-0 border-t-2 border-dashed border-basil"
                style={{ bottom: `${(target / maxRate) * 100}%` }}
                aria-hidden
              >
                <span className="absolute -top-5 right-0 font-mono text-[11px] text-basil">target {fmtPct(target)}</span>
              </div>
              {series.map((s) => (
                <div key={s.weekStart.toISOString()} className="flex flex-1 flex-col items-center justify-end self-stretch">
                  <span className="mb-1 font-mono text-sm font-semibold">{fmtPct(s.rate)}</span>
                  <div
                    className={`w-full max-w-24 rounded-t-sm ${s.rate !== null && s.rate <= target ? "bg-basil" : "bg-tomato"} ${s.isCurrent ? "" : "opacity-70"}`}
                    style={{ height: `${((s.rate ?? 0) / maxRate) * 100}%` }}
                  />
                </div>
              ))}
            </div>
            <div className="mt-1 flex gap-6 pl-1">
              {series.map((s, i) => (
                <span key={i} className="flex-1 text-center font-mono text-[11px] text-ink-soft">
                  {weekLabel(s.weekStart, i, series.length)}
                </span>
              ))}
            </div>
          </section>

          <section aria-labelledby="where">
            <h2 id="where" className="font-display text-2xl font-bold uppercase tracking-wide">
              Where this week&apos;s money went
            </h2>
            {perIngredient.length === 0 ? (
              <p className="mt-2 text-sm text-ink-soft">Nothing wasted yet this week.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {perIngredient.map((p) => (
                  <li key={p.ingredientId} className="grid grid-cols-[7rem_1fr_6rem] items-center gap-3 text-sm">
                    <span className="truncate">{p.name}</span>
                    <span className="h-3 rounded-full bg-steel-dark/60">
                      <span className="block h-3 rounded-full bg-tomato" style={{ width: `${(p.wastedCost / maxCost) * 100}%` }} />
                    </span>
                    <span className="text-right font-mono tabular-nums">{fmtEur(p.wastedCost)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="lg:pt-2">
          <BinLog entries={recent} />
        </aside>
      </main>
    </>
  );
}

export default function Dashboard() {
  return (
    <Suspense fallback={<PageLoading />}>
      <DashboardContent />
    </Suspense>
  );
}
