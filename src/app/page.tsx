import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { PageLoading } from "@/components/PageLoading";
import { getDb } from "@/db/client";
import { getDashboardData } from "@/server/dashboard";
import { fmtAmount, fmtEur, fmtPct } from "@/domain/format";
import { foodIcon } from "@/domain/foodIcon";
import type { RipeSlot } from "@/domain/pantry";
import { KitchenNav } from "@/components/KitchenNav";
import { BinLog } from "@/components/BinLog";
import { AutoRefresh } from "@/components/AutoRefresh";
import { WasteChart } from "@/components/WasteChart";
import { GreenMilestone } from "@/components/GreenMilestone";

const DAY = 86_400_000;
const weekday = (d: Date) => d.toLocaleDateString("en-GB", { timeZone: "Europe/Madrid", weekday: "short" });
const weekLabel = (d: Date, i: number, n: number) =>
  i === n - 1 ? "This week" : `w/c ${d.toLocaleDateString("en-GB", { timeZone: "Europe/Madrid", day: "numeric", month: "short" })}`;

const SLOTS: Array<{ slot: RipeSlot; title: string; lead: string }> = [
  { slot: "today", title: "Today", lead: "Ripe: use these first" },
  { slot: "tomorrow", title: "Tomorrow", lead: "Nearly ripe" },
  { slot: "soon", title: "In 2–3 days", lead: "Still firm" },
  { slot: "later", title: "Later", lead: "Keep for later" },
];

/** "goes off Sat" / "goes off today" / "past its best" */
function goesOff(badAt: Date, now: Date) {
  const days = (badAt.getTime() - now.getTime()) / DAY;
  if (days < 0) return { text: "past its best: check it", urgent: true };
  if (days < 1) return { text: "goes off today", urgent: true };
  if (days < 2) return { text: "goes off tomorrow", urgent: true };
  return { text: `good until ${weekday(badAt)}`, urgent: false };
}

async function DashboardContent() {
  await connection();
  const data = await getDashboardData(await getDb());
  if (!data) return <p className="p-10">No restaurant found. Run <code>npm run db:seed</code>.</p>;
  const { restaurant, series, current, baselineRate, recent, perIngredient, today } = data;
  const now = new Date();
  const target = restaurant.targetWasteRate;
  const maxRate = Math.max(target * 1.5, ...series.map((s) => s.rate ?? 0));
  const maxCost = Math.max(1, ...perIngredient.map((p) => p.wastedCost));
  const weekWasted = today.days.reduce((s, d) => s + d.wasted, 0);
  const weekSaveable = today.days.reduce((s, d) => s + d.saveable, 0);
  const reduction =
    current.rate !== null && baselineRate ? Math.round(((baselineRate - current.rate) / baselineRate) * 100) : null;

  return (
    <>
      <KitchenNav restaurant={restaurant.name} active="/" badgeHref={`/badge/${restaurant.slug}`} />
      <AutoRefresh />
      <GreenMilestone restaurant={restaurant.name} reduction={reduction} />
      <main className="mx-auto max-w-[90rem] space-y-6 px-4 py-6 lg:px-6">
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
          {/* the money, day by day */}
          <section aria-labelledby="money" className="rounded-[2rem] bg-ink p-6 text-white lg:p-8">
            <div className="flex flex-wrap items-end justify-between gap-6">
              <div>
                <p id="money" className="text-sm text-white/60">
                  Thrown away, last 7 days
                </p>
                <p key={weekWasted.toFixed(2)} className="bump mt-1 font-display text-5xl font-black tabular-nums lg:text-6xl">
                  {fmtEur(weekWasted)}
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-sm">
                <span className="rounded-full bg-lime px-3.5 py-1.5 font-semibold text-ink">{fmtEur(weekSaveable)} could be saved</span>
                <span className="rounded-full bg-white/10 px-3.5 py-1.5">
                  waste rate {fmtPct(current.rate)} · target {fmtPct(target)}
                </span>
                {reduction !== null && (
                  <span className="rounded-full bg-white/10 px-3.5 py-1.5">
                    {reduction > 0 ? "−" : "+"}
                    {Math.abs(reduction)}% since week 1
                  </span>
                )}
              </div>
            </div>
            <div className="mt-6">
              <WasteChart days={today.days} />
            </div>
            <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-white/60">
              <span>
                <span className="text-[#ff8a70]">━</span> € thrown away
              </span>
              <span>
                <span className="text-lime">━</span> € a better order or using the oldest box first would have saved
              </span>
            </p>
          </section>

          {/* what needs doing about stock */}
          <div className="space-y-6">
            <section aria-labelledby="out" className="rounded-[1.75rem] bg-white p-5 shadow-sm">
              <h2 id="out" className="font-display text-xl font-extrabold">
                Running out
              </h2>
              <p className="text-xs text-ink-soft">Ends before the next delivery, at the usual pace (estimate).</p>
              {today.runningOut.length === 0 ? (
                <p className="mt-3 text-sm text-ink-soft">Nothing. Everything lasts until its next delivery.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {today.runningOut.map((p) => (
                    <li key={p.ingredientId} className="flex items-center gap-3 rounded-2xl bg-tomato-soft px-3 py-2.5">
                      <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-2xl bg-white text-2xl">
                        {foodIcon(p.name, p.category)}
                      </span>
                      <span className="min-w-0 flex-1 text-sm leading-tight">
                        <span className="block font-semibold">{p.name}</span>
                        <span className="text-xs text-ink-soft">
                          {fmtAmount(p.stock, p.unit)} left · lasts ~{Math.max(0, Math.round(p.daysLeft * 10) / 10)} day
                          {Math.round(p.daysLeft) === 1 ? "" : "s"}
                          {p.nextDelivery ? ` · next delivery ${weekday(p.nextDelivery)}` : ""}
                        </span>
                      </span>
                      <Link href="/orders" className="shrink-0 rounded-full bg-ink px-3 py-1.5 text-xs font-semibold text-white">
                        Order
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section aria-labelledby="much" className="rounded-[1.75rem] bg-white p-5 shadow-sm">
              <h2 id="much" className="font-display text-xl font-extrabold">
                Too much
              </h2>
              <p className="text-xs text-ink-soft">Won&apos;t be used before it goes off (estimate).</p>
              {today.tooMuch.length === 0 ? (
                <p className="mt-3 text-sm text-ink-soft">Nothing piling up.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {today.tooMuch.map((p) => (
                    <li key={p.ingredientId} className="flex items-center gap-3 rounded-2xl bg-[#fff6d6] px-3 py-2.5">
                      <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-2xl bg-white text-2xl">
                        {foodIcon(p.name, p.category)}
                      </span>
                      <span className="min-w-0 flex-1 text-sm leading-tight">
                        <span className="block font-semibold">{p.name}</span>
                        <span className="text-xs text-ink-soft">
                          ~{fmtAmount(p.excess, p.unit)} extra of {fmtAmount(p.stock, p.unit)} on the shelf
                        </span>
                      </span>
                      <span className="w-24 shrink-0 text-right text-[11px] leading-tight text-ink-soft">
                        {p.rotate ? "open the oldest box first" : "use it in today's specials"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>

        {/* ripe on your schedule */}
        <section aria-labelledby="ripe" className="rounded-[2rem] bg-white p-6 shadow-sm lg:p-8">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="ripe" className="font-display text-2xl font-extrabold">
              Ripe on your schedule
            </h2>
            <p className="text-sm text-ink-soft">Each box from its delivery day. Use the oldest box first.</p>
          </div>
          <ol className="mt-6 grid gap-6 md:grid-cols-2 xl:grid-cols-4">
            {SLOTS.map(({ slot, title, lead }, i) => {
              const cards = today.ripe.filter((c) => c.slot === slot);
              return (
                <li key={slot}>
                  <div className="flex items-center gap-2">
                    <span aria-hidden className={`size-4 rounded-full ${i === 0 ? "bg-basil" : "border-2 border-basil bg-white"}`} />
                    <span aria-hidden className="hidden h-0 flex-1 border-t-2 border-dotted border-steel-dark xl:block" />
                  </div>
                  <p className="mt-2 font-display text-lg font-extrabold">{title}</p>
                  <p className="text-xs text-ink-soft">{lead}</p>
                  {cards.length === 0 ? (
                    <p className="mt-3 rounded-2xl bg-row px-4 py-6 text-center text-sm text-ink-soft">Nothing</p>
                  ) : (
                    <ul className="mt-3 space-y-3">
                      {cards.map((c) => {
                        const off = goesOff(c.badAt, now);
                        return (
                          <li key={`${c.ingredientId}-${c.arrived.toISOString()}`} className="flex items-center gap-3 rounded-[1.25rem] bg-row p-2.5">
                            <span aria-hidden className="grid size-16 shrink-0 place-items-center rounded-2xl bg-white text-4xl shadow-sm">
                              {foodIcon(c.name, c.category)}
                            </span>
                            <span className="min-w-0 text-sm leading-tight">
                              <span className="block font-semibold">{c.name}</span>
                              <span className="text-xs text-ink-soft">
                                {fmtAmount(c.kg, c.unit)} · {weekday(c.arrived)} box
                              </span>
                              <span className={`mt-1 block text-xs font-medium ${off.urgent ? "text-tomato" : "text-basil"}`}>{off.text}</span>
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>
        </section>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_24rem]">
          <section aria-labelledby="weeks" className="rounded-[1.75rem] bg-white p-5 shadow-sm">
            <h2 id="weeks" className="font-display text-xl font-extrabold">
              Waste rate by week
            </h2>
            <p className="text-xs text-ink-soft">€ thrown away ÷ € bought.</p>
            <div className="relative mt-8 flex h-40 items-end gap-3">
              <div className="absolute inset-x-0 border-t-2 border-dashed border-ink/40" style={{ bottom: `${(target / maxRate) * 100}%` }} aria-hidden>
                <span className="absolute -top-6 right-0 rounded-full bg-ink px-2 py-0.5 text-[11px] font-semibold text-lime">target {fmtPct(target)}</span>
              </div>
              {series.map((s) => (
                <div key={s.weekStart.toISOString()} className="flex flex-1 flex-col items-center justify-end self-stretch">
                  <span className="mb-1 text-xs font-bold tabular-nums">{fmtPct(s.rate)}</span>
                  <div
                    className={`w-full max-w-16 rounded-xl ${s.isCurrent ? "bg-lime" : s.rate !== null && s.rate <= target ? "bg-ink" : "bg-ink/20"}`}
                    style={{ height: `${((s.rate ?? 0) / maxRate) * 100}%` }}
                  />
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-3">
              {series.map((s, i) => (
                <span key={i} className="flex-1 text-center text-[11px] text-ink-soft">
                  {weekLabel(s.weekStart, i, series.length)}
                </span>
              ))}
            </div>
          </section>

          <section aria-labelledby="where" className="rounded-[1.75rem] bg-white p-5 shadow-sm">
            <h2 id="where" className="font-display text-xl font-extrabold">
              Where this week&apos;s money went
            </h2>
            {perIngredient.length === 0 ? (
              <p className="mt-2 text-sm text-ink-soft">Nothing wasted yet this week.</p>
            ) : (
              <ul className="mt-4 space-y-2.5">
                {perIngredient.map((p) => (
                  <li key={p.ingredientId} className="grid grid-cols-[1.75rem_6.5rem_1fr_4.5rem] items-center gap-2 text-sm">
                    <span aria-hidden className="text-lg">
                      {foodIcon(p.name)}
                    </span>
                    <span className="truncate font-medium">{p.name}</span>
                    <span className="h-2.5 rounded-full bg-row">
                      <span className="block h-2.5 rounded-full bg-ink" style={{ width: `${(p.wastedCost / maxCost) * 100}%` }} />
                    </span>
                    <span className="text-right font-semibold tabular-nums">{fmtEur(p.wastedCost)}</span>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/orders" className="mt-5 flex items-center justify-between rounded-2xl bg-ink px-4 py-3 text-sm font-semibold text-white hover:bg-ink/90">
              Cut next week&apos;s order <span aria-hidden className="text-lime">→</span>
            </Link>
          </section>

          <BinLog entries={recent} />
        </div>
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
