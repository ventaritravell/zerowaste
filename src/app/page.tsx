import { Suspense } from "react";
import Link from "next/link";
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
      <main className="mx-auto grid max-w-6xl gap-6 px-5 pt-4 pb-10 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <section aria-labelledby="lost" className="relative overflow-hidden rounded-[2rem] bg-lime p-6 text-ink shadow-[0_18px_40px_-24px_rgb(19_51_17/0.6)] sm:p-8">
            <p id="lost" className="text-sm font-semibold">Money thrown away this week</p>
            <p
              key={current.wastedCost.toFixed(2)}
              className="bump mt-1 font-display text-[clamp(3.75rem,10vw,7.5rem)] leading-[0.9] font-black tracking-tight tabular-nums"
            >
              {fmtEur(current.wastedCost)}
            </p>
            <p className="mt-4 text-sm font-medium text-ink/75">
              {fmtKg(current.wastedKg)} in the bin · {fmtEur(current.purchasedCost)} bought this week
            </p>
            <span aria-hidden className="pointer-events-none absolute -right-6 -bottom-10 font-display text-[9rem] leading-none font-black text-ink/[0.06] select-none">
              bin
            </span>
          </section>

          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="ticket px-5 pt-4">
              <dt className="text-xs font-medium text-ink-soft">Last 7 days</dt>
              <dd className={`font-display text-3xl font-black ${current.rate !== null && current.rate <= target ? "text-basil" : "text-tomato"}`}>
                {fmtPct(current.rate)}
              </dd>
              <dd className="text-xs text-ink-soft">target {fmtPct(target)}</dd>
            </div>
            <div className="ticket px-5 pt-4">
              <dt className="text-xs font-medium text-ink-soft">Since week 1</dt>
              <dd className="font-display text-3xl font-black">
                {reduction === null ? "—" : `${reduction > 0 ? "−" : "+"}${Math.abs(reduction)}%`}
              </dd>
              <dd className="text-xs text-ink-soft">waste rate, from {fmtPct(baselineRate)}</dd>
            </div>
            <div className="ticket px-5 pt-4">
              <dt className="text-xs font-medium text-ink-soft">Not ordered</dt>
              <dd className="font-display text-3xl font-black text-basil">{fmtKg(kgAvoided)}</dd>
              <dd className="text-xs text-ink-soft">cut from supplier orders</dd>
            </div>
          </dl>

          <Link
            href="/orders"
            className="flex items-center justify-between gap-4 rounded-[1.5rem] bg-ink px-6 py-5 text-white hover:bg-ink/95"
          >
            <span>
              <span className="block font-display text-lg font-extrabold">Cut next week&apos;s order</span>
              <span className="text-sm text-white/70">Draft supplier orders from what went in the bin</span>
            </span>
            <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-lime text-xl font-black text-ink">
              →
            </span>
          </Link>

          <section aria-labelledby="weeks" className="ticket px-6 pt-5">
            <h2 id="weeks" className="font-display text-xl font-extrabold">
              Waste rate by week
            </h2>
            <p className="text-sm text-ink-soft">€ thrown away ÷ € bought. This week&apos;s bar covers the last 7 days.</p>
            <div className="relative mt-8 flex h-48 items-end gap-4 pl-1">
              <div
                className="absolute inset-x-0 border-t-2 border-dashed border-ink/40"
                style={{ bottom: `${(target / maxRate) * 100}%` }}
                aria-hidden
              >
                <span className="absolute -top-6 right-0 rounded-full bg-ink px-2 py-0.5 text-[11px] font-semibold text-lime">
                  target {fmtPct(target)}
                </span>
              </div>
              {series.map((s) => (
                <div key={s.weekStart.toISOString()} className="flex flex-1 flex-col items-center justify-end self-stretch">
                  <span className="mb-1 text-sm font-bold tabular-nums">{fmtPct(s.rate)}</span>
                  <div
                    className={`w-full max-w-20 rounded-2xl ${s.isCurrent ? "bg-lime" : s.rate !== null && s.rate <= target ? "bg-ink" : "bg-ink/20"}`}
                    style={{ height: `${((s.rate ?? 0) / maxRate) * 100}%` }}
                  />
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-4 pl-1">
              {series.map((s, i) => (
                <span key={i} className="flex-1 text-center text-[11px] font-medium text-ink-soft">
                  {weekLabel(s.weekStart, i, series.length)}
                </span>
              ))}
            </div>
          </section>

          <section aria-labelledby="where" className="ticket px-6 pt-5">
            <h2 id="where" className="font-display text-xl font-extrabold">
              Where this week&apos;s money went
            </h2>
            {perIngredient.length === 0 ? (
              <p className="mt-2 text-sm text-ink-soft">Nothing wasted yet this week.</p>
            ) : (
              <ul className="mt-4 space-y-2.5">
                {perIngredient.map((p) => (
                  <li key={p.ingredientId} className="grid grid-cols-[7rem_1fr_5rem] items-center gap-3 text-sm">
                    <span className="truncate font-medium">{p.name}</span>
                    <span className="h-3 rounded-full bg-row">
                      <span className="block h-3 rounded-full bg-ink" style={{ width: `${(p.wastedCost / maxCost) * 100}%` }} />
                    </span>
                    <span className="text-right font-semibold tabular-nums">{fmtEur(p.wastedCost)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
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
