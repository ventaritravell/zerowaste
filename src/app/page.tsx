import { isScrap } from "@/vision/match";
import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { PageLoading } from "@/components/PageLoading";
import { getDb } from "@/db/client";
import { getDashboardData } from "@/server/dashboard";
import { getOrderBoard } from "@/server/orderBoard";
import { OrderAutopilot } from "@/components/today/OrderAutopilot";
import { fmtAmount, fmtEur, fmtKg, fmtPct } from "@/domain/format";
import { co2eOf } from "@/domain/metrics";
import type { RipeSlot } from "@/domain/pantry";
import { KitchenNav } from "@/components/KitchenNav";
import { BinLog } from "@/components/BinLog";
import { AutoRefresh } from "@/components/AutoRefresh";
import { WasteChart } from "@/components/WasteChart";
import { GreenMilestone } from "@/components/GreenMilestone";
import { FoodIcon } from "@/components/FoodIcon";
import { Globe } from "@/components/today/Globe";
import { FoodScan } from "@/components/today/FoodScan";
import { Bin3D } from "@/components/today/Bin3D";
import { CompostCard } from "@/components/today/CompostCard";
import { COMPOST_YIELD, compostFrom } from "@/domain/compost";
import { Card } from "@/components/ui";
import {
  DaysLeftCard,
  type NeedItem,
  type ShelfItem,
} from "@/components/DaysLeftCard";

const DAY = 86_400_000;
const TZ = "Europe/Madrid";
const weekday = (d: Date) =>
  d.toLocaleDateString("en-GB", { timeZone: TZ, weekday: "short" });
const weekLabel = (d: Date, i: number, n: number) =>
  i === n - 1
    ? "This week"
    : `w/c ${d.toLocaleDateString("en-GB", { timeZone: TZ, day: "numeric", month: "short" })}`;

function greeting(now: Date) {
  const h = Number(
    now.toLocaleString("en-GB", {
      timeZone: TZ,
      hour: "2-digit",
      hour12: false,
    }),
  );
  return h < 12 ? "Good morning" : h < 19 ? "Good afternoon" : "Good evening";
}

const RIPE_ORDER: RipeSlot[] = ["today", "tomorrow", "soon", "later"];
const RIPE_WORD: Record<RipeSlot, string> = {
  today: "Ripe today",
  tomorrow: "Ripe tomorrow",
  soon: "In 2–3 days",
  later: "Later",
};
const TILE_TINT = [
  "bg-[#fff4d9]",
  "bg-lime-soft",
  "bg-tomato-soft",
  "bg-basil-soft",
];

function goesOff(badAt: Date, now: Date) {
  const days = (badAt.getTime() - now.getTime()) / DAY;
  if (days < 0) return "Past its best";
  if (days < 1) return "Goes off today";
  if (days < 2) return "Goes off tomorrow";
  return `Good until ${weekday(badAt)}`;
}

/** One number on the Earth panel: a small label, the figure, and a short note. */
function WorldStat({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "gain" }) {
  return (
    <div className="min-w-0 leading-tight">
      <dt className="font-mono text-[11px] leading-snug text-white/55">{label}</dt>
      <dd className={`font-display text-2xl tabular-nums sm:text-3xl ${tone === "gain" ? "text-gain" : "text-white"}`}>{value}</dd>
      {note && <dd className="text-[11px] text-white/55">{note}</dd>}
    </div>
  );
}

/** Hours and minutes in the kitchen's time zone. */
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

/** The heap on the scanner panel shows these foods; each gets this week's binned kilos if the kitchen uses it. */
const SCAN_FOODS: Record<string, string[]> = {
  banana: ["banana"],
  orange: ["orange"],
  spinach: ["spinach"],
};

/** This week's waste rate as a ring, with the target marked on it. */
function RateDonut({ rate, target }: { rate: number | null; target: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const max = Math.max(target * 2, (rate ?? 0) * 1.2, 0.01);
  const filled = Math.min(1, (rate ?? 0) / max);
  const tgt = target / max;
  const over = rate !== null && rate > target;
  const angle = tgt * 2 * Math.PI - Math.PI / 2;
  return (
    <section
      aria-labelledby="rate-h"
      className="flex flex-col rounded-[1.75rem] bg-ink p-5 text-white shadow-lg"
    >
      <h2 id="rate-h" className="font-display text-lg font-extrabold">
        Binned this week
      </h2>
      <p className="text-xs text-white/70">Share of what you bought</p>
      <div className="relative mx-auto mt-4 size-44">
        <svg
          viewBox="0 0 120 120"
          className="size-full -rotate-90"
          role="img"
          aria-label={`${fmtPct(rate)} binned, target ${fmtPct(target)}`}
        >
          <defs>
            <pattern
              id="hatch"
              width="4"
              height="4"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width="4" height="4" fill={over ? "#ff5a3c" : "#8f97ff"} />
              <rect width="1.5" height="4" fill="rgb(11 13 18 / 0.35)" />
            </pattern>
          </defs>
          <circle
            cx="60"
            cy="60"
            r={r}
            fill="none"
            stroke="rgb(255 255 255 / 0.12)"
            strokeWidth="14"
          />
          <circle
            cx="60"
            cy="60"
            r={r}
            fill="none"
            stroke="url(#hatch)"
            strokeWidth="14"
            strokeDasharray={`${filled * c} ${c}`}
            strokeLinecap="round"
          />
        </svg>
        <span
          aria-hidden
          className="absolute h-4 w-1 rounded-full bg-white"
          style={{
            left: `${50 + 43.3 * Math.cos(angle)}%`,
            top: `${50 + 43.3 * Math.sin(angle)}%`,
            transform: `translate(-50%, -50%) rotate(${angle + Math.PI / 2}rad)`,
          }}
        />
        <span className="absolute inset-0 grid place-items-center text-center leading-tight">
          <span>
            <span className="block font-display text-4xl font-light tabular-nums">
              {fmtPct(rate)}
            </span>
            <span className="text-xs text-white/70">
              target {fmtPct(target)}
            </span>
          </span>
        </span>
      </div>
      <p
        className={`mt-3 text-center text-sm font-semibold ${over ? "text-[#ff5a3c]" : "text-gain"}`}
      >
        {rate === null
          ? "Not enough data yet"
          : over
            ? "Above your target"
            : "Under your target"}
      </p>
    </section>
  );
}

async function DashboardContent() {
  await connection();
  const db = await getDb();
  const data = await getDashboardData(db);
  if (!data)
    return (
      <p className="p-10">
        No restaurant found. Run <code>npm run db:seed</code>.
      </p>
    );
  const {
    restaurant,
    series,
    current,
    baselineRate,
    recent,
    binToday,
    perIngredient,
    catalog,
    today,
    binWeeks,
  } = data;
  const now = new Date();
  const board = await getOrderBoard(db, restaurant, now);
  // what the AI changed in next week's order: food bought less of, and each supplier's biggest change
  const orderSavedKg = board.initial.reduce((s, o) => s + o.lines.reduce((t, l) => t + Math.max(0, l.lastWeekKg - l.nextKg), 0), 0);
  const orderChanges = board.initial
    .map((o) => {
      const top = o.lines
        .filter((l) => l.lastWeekKg > 0 && Math.abs(l.nextKg - l.lastWeekKg) / l.lastWeekKg >= 0.05)
        .map((l) => ({ supplier: o.supplier.name, name: l.name, pct: Math.round(((l.nextKg - l.lastWeekKg) / l.lastWeekKg) * 100) }))
        .sort((x, y) => Math.abs(y.pct) - Math.abs(x.pct))[0];
      return top;
    })
    .filter((c) => c !== undefined)
    .slice(0, 3);
  const short = restaurant.name.split(" ")[0];
  const target = restaurant.targetWasteRate;
  const maxRate = Math.max(target * 1.5, ...series.map((s) => s.rate ?? 0));
  const byKg = [...perIngredient].sort((a, b) => b.wastedKg - a.wastedKg);
  const maxKg = Math.max(0.1, ...byKg.map((p) => p.wastedKg));
  const weekWasted = today.days.reduce((s, d) => s + d.wasted, 0);
  const weekSaveable = today.days.reduce((s, d) => s + d.saveable, 0);
  const weekWastedKg = today.days.reduce((s, d) => s + d.wastedKg, 0);
  const weekSaveableKg = today.days.reduce((s, d) => s + d.saveableKg, 0);
  const budget = target * current.purchasedCost;
  const usedPct = budget > 0 ? Math.round((weekWasted / budget) * 100) : 0;
  // the same limit in kilos: the bin may hold this much food before the week goes over target
  const limitKg = usedPct > 0 ? weekWastedKg / (usedPct / 100) : null;
  const reduction =
    current.rate !== null && baselineRate
      ? Math.round(((baselineRate - current.rate) / baselineRate) * 100)
      : null;
  // −69% in kilos: that share of week 1's bin is food that no longer gets thrown away each week
  const keptKg =
    reduction !== null && reduction > 0 && series[0]
      ? (series[0].wastedKg * reduction) / 100
      : 0;
  const dateLine = now.toLocaleDateString("en-GB", {
    timeZone: TZ,
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  // trim (peels, pits) is listed but isn't food wasted
  const todayKg = binToday.filter((e) => !isScrap(e.label)).reduce((n, e) => n + e.kg, 0);
  const todayCost = binToday.reduce((n, e) => n + e.cost, 0);
  const kgByFood = Object.fromEntries(
    Object.entries(SCAN_FOODS).map(([key, words]) => [
      key,
      perIngredient.filter((p) => words.some((w) => p.name.toLowerCase().includes(w))).reduce((n, p) => n + p.wastedKg, 0),
    ]),
  );
  // this week's fruit and veg scraps, as compost for a vegetable garden
  const categoryOf = new Map(catalog.map((c) => [c.id, c.category]));
  const fromFood = compostFrom(
    perIngredient.map((p) => ({ name: p.name, category: categoryOf.get(p.ingredientId) ?? "other", kg: p.wastedKg })),
  );
  // the bin log's own count: compostable food plus trim (peels, pits), over the same rolling 7 days
  const compost = { ...fromFood, scrapsKg: binWeeks[0].compostKg, compostKg: binWeeks[0].compostKg * COMPOST_YIELD };
  const ripe = [...today.ripe]
    .sort((a, b) => RIPE_ORDER.indexOf(a.slot) - RIPE_ORDER.indexOf(b.slot))
    .slice(0, 3);

  const shelf: ShelfItem[] = today.shelf.map((p) => ({
    key: String(p.ingredientId),
    name: p.name,
    category: p.category,
    amount: fmtAmount(p.stock, p.unit),
    days: p.offInDays,
  }));
  const needs: NeedItem[] = today.needs.map((n) => ({
    key: `${n.kind}-${n.ingredientId}`,
    name: n.name,
    category: n.category,
    kind: n.kind,
    detail:
      n.kind === "out"
        ? `${fmtAmount(n.stock, n.unit)} left · lasts ~${Math.max(0, Math.round(n.days))} day${Math.round(n.days) === 1 ? "" : "s"}${n.nextDelivery ? ` · next delivery ${weekday(n.nextDelivery)}` : ""}`
        : n.kind === "much"
          ? `~${fmtAmount(n.excess, n.unit)} extra · put it in today's specials`
          : `Open the ${weekday(n.oldest)} box first`,
  }));

  return (
    <>
      <KitchenNav
        restaurant={restaurant.name}
        active="/"
        badgeHref={`/badge/${restaurant.slug}`}
      />
      <AutoRefresh />
      <GreenMilestone restaurant={restaurant.name} reduction={reduction} />

      <main className="mx-auto max-w-[84rem] space-y-4 px-4 py-4 text-ink lg:px-8 lg:py-5">
        <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h1 className="font-display text-3xl leading-none sm:text-4xl">
            {greeting(now)}, {short}
          </h1>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-ink-soft">
            <span className="flex items-center gap-1.5 text-ink">
              <span aria-hidden className="rec-blink size-2 rounded-full bg-tomato" /> LIVE
            </span>
            <span>BIN_CAM_01</span>
            <span>{dateLine}</span>
          </p>
        </header>

        {/* the first glance: the Earth, the scanner, today's bin and next week's order, in one screen on a laptop */}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:h-[calc(100svh-12.5rem)] lg:min-h-[36rem] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_minmax(0,0.95fr)] lg:grid-rows-[minmax(0,1.1fr)_minmax(0,1fr)]">
          {/* your impact, on a turning Earth */}
          <section
            aria-labelledby="world-h"
            className="relative order-4 min-h-[27rem] overflow-hidden rounded-[2rem] bg-ink text-white lg:order-none lg:col-start-1 lg:row-start-1 lg:min-h-0"
          >
            <Globe city={restaurant.city} className="absolute inset-x-0 top-10 bottom-28" />
            <div className="pointer-events-none relative flex h-full flex-col justify-between p-5">
              <div>
                <p className="font-mono text-xs text-scan">your impact · {restaurant.city}</p>
                <h2 id="world-h" className="mt-1 font-display text-2xl">
                  Less food in the bin
                </h2>
              </div>
              <dl className="-mx-5 -mb-5 grid grid-cols-3 gap-2 bg-gradient-to-t from-ink via-ink/90 to-transparent px-5 pt-10 pb-5">
                <WorldStat label="Binned · 7 days" value={fmtKg(weekWastedKg)} note={`${fmtEur(weekWasted)} of food`} />
                <WorldStat
                  label="Could have stayed out"
                  value={fmtKg(weekSaveableKg)}
                  note={`with a better order · ${fmtEur(weekSaveable)}`}
                  tone="gain"
                />
                <WorldStat
                  label="Since week 1"
                  value={reduction === null ? "–" : `${reduction > 0 ? "−" : "+"}${Math.abs(reduction)}%`}
                  note={keptKg > 0.05 ? `${fmtKg(keptKg)} less a week` : undefined}
                  tone={reduction !== null && reduction > 0 ? "gain" : undefined}
                />
                {/* this week's waste limit, as a slim bar */}
                <div className="col-span-3 mt-1">
                  <div
                    role="meter"
                    aria-label="Waste limit used this week"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.min(100, usedPct)}
                    className="h-1.5 overflow-hidden rounded-full bg-white/10"
                  >
                    <div
                      className={`h-full rounded-full ${usedPct <= 100 ? "bg-scan" : "bg-[#ff5a3c]"}`}
                      style={{ width: `${Math.min(100, usedPct)}%` }}
                    />
                  </div>
                  <p className="mt-1 font-mono text-[11px] text-white/55">
                    {usedPct}% of this week&apos;s waste limit{limitKg !== null && <> · {fmtKg(weekWastedKg)} of ~{fmtKg(limitKg)}</>}
                  </p>
                </div>
              </dl>
            </div>
          </section>

          {/* the scanner: 3D food from the presentation, and the way into the bin camera */}
          <section
            aria-labelledby="scan-h"
            className="relative order-1 min-h-[24rem] overflow-hidden rounded-[2rem] bg-[radial-gradient(ellipse_80%_70%_at_60%_40%,#33363f,#1a1c22_55%,#0c0d10)] text-white lg:order-none lg:col-start-2 lg:row-start-1 lg:min-h-0"
          >
            <FoodScan kgByFood={kgByFood} className="absolute inset-x-0 top-12 bottom-32" />
            <div className="pointer-events-none relative flex h-full flex-col justify-between p-5">
              <p className="flex items-center gap-3 font-mono text-xs">
                <span className="flex items-center gap-1.5">
                  <span aria-hidden className="rec-blink size-2 rounded-full bg-tomato" /> REC
                </span>
                <span className="text-white/60">BIN_CAM_01 · scanning</span>
              </p>
              <div className="flex flex-col items-center gap-2 text-center">
                <h2 id="scan-h" className="font-display text-2xl sm:text-3xl">
                  Scan a throw
                </h2>
                <Link
                  href="/bin"
                  className="pointer-events-auto flex items-center gap-3 rounded-full bg-lime px-9 py-4 text-lg font-semibold text-white shadow-[0_10px_40px_rgba(51,64,255,0.55)] transition hover:scale-[1.03] hover:brightness-110"
                >
                  <span aria-hidden className="relative grid size-3 place-items-center">
                    <span className="absolute size-3 animate-ping rounded-full bg-white/60 motion-reduce:hidden" />
                    <span className="size-3 rounded-full bg-white" />
                  </span>
                  Scan now
                </Link>
                <p className="text-xs text-white/60">Hold it under the bin camera. It names it and weighs it.</p>
              </div>
            </div>
          </section>

          {/* what went in the bin today */}
          <section
            aria-labelledby="today-bin-h"
            className="order-2 flex min-h-0 flex-col rounded-[2rem] bg-white p-5 shadow-sm lg:order-none lg:col-start-3 lg:row-span-2 lg:row-start-1"
          >
            <div className="flex items-baseline justify-between gap-2">
              <h2 id="today-bin-h" className="font-display text-2xl">
                In the bin today
              </h2>
              <span className="font-mono text-xs text-ink-soft">
                {binToday.length} {binToday.length === 1 ? "throw" : "throws"}
              </span>
            </div>
            {binToday.length === 0 ? (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center py-4 text-center">
                <Bin3D className="h-48 w-full max-w-[16rem] lg:h-auto lg:max-h-[18rem] lg:min-h-[9rem] lg:flex-1" />
                <div className="mt-2">
                  <p className="text-ink-soft">Nothing in the bin yet today.</p>
                  <Link href="/bin" className="mt-2 inline-block font-semibold text-lime hover:underline">
                    Open the bin camera →
                  </Link>
                </div>
              </div>
            ) : (
              <ul className="mt-3 min-h-0 flex-1 divide-y divide-steel-dark overflow-y-auto">
                {binToday.map((e) => (
                  <li key={e.id} className="flex items-center gap-3 py-2.5">
                    <FoodIcon name={e.label} size={36} className="shrink-0" />
                    <span className="min-w-0 flex-1 leading-tight">
                      <span className="block truncate font-semibold">{e.label}</span>
                      <span className="block font-mono text-[11px] text-ink-soft">
                        {clock(e.loggedAt)} · {e.source === "manual" ? "by hand" : "camera"}
                        {isScrap(e.label) && " · trim → compost"}
                      </span>
                    </span>
                    <span className="text-right leading-tight">
                      <span className="block font-display text-lg tabular-nums">{fmtAmount(e.kg, e.unit)}</span>
                      <span className="block text-[11px] text-ink-soft">{fmtEur(e.cost)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 border-t border-steel-dark pt-3">
              <p className="flex items-baseline justify-between">
                <span className="text-sm text-ink-soft">Total today</span>
                <span className="font-display text-3xl tabular-nums">{fmtKg(todayKg)}</span>
              </p>
              <p className="text-right text-xs text-ink-soft">
                {fmtEur(todayCost)} of food · ≈ {fmtKg(co2eOf(todayKg))} CO₂e
              </p>
            </div>
          </section>

          {/* next week's order, drafted from past orders and the bin, sent on Telegram */}
          <OrderAutopilot
            savedKg={orderSavedKg}
            changes={orderChanges}
            connected={board.telegram.connected}
            className="order-3 lg:order-none lg:col-span-2 lg:col-start-1 lg:row-start-2"
          />
        </div>

        {/* the bin's scraps, offered to a vegetable garden as compost */}
        <CompostCard
          compost={compost}
          kitchen={restaurant.name}
          city={restaurant.city}
          trimKg={binWeeks[0].trimKg}
          binnedKg={binWeeks[0].avoidableKg}
          history={binWeeks.map((w) => w.compostKg).reverse()}
        />

        {/* fruit to use first */}
        {ripe.length > 0 && (
          <section aria-labelledby="ripe-h" className="rounded-[2rem] bg-white p-5 shadow-sm">
            <h2 id="ripe-h" className="font-display text-xl">
              Use these first
            </h2>
            <ul className="mt-3 grid gap-3 sm:grid-cols-3">
              {ripe.map((c, j) => (
                <li
                  key={`${c.ingredientId}-${c.arrived.toISOString()}`}
                  className={`flex items-center gap-3 rounded-[1.25rem] p-3 ${TILE_TINT[(c.ingredientId + j) % TILE_TINT.length]}`}
                >
                  <FoodIcon name={c.name} category={c.category} size={52} className="shrink-0 drop-shadow-lg" />
                  <span className="min-w-0 leading-tight">
                    <span className="block truncate font-semibold">{c.name}</span>
                    <span className="block text-xs text-ink-soft">{fmtAmount(c.kg, c.unit)}</span>
                    <span className="block text-[11px] font-semibold text-basil">{RIPE_WORD[c.slot]}</span>
                    <span className="block text-[11px] text-ink-soft">{goesOff(c.badAt, now)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* days left + this week's rate */}
        <div className="grid items-start gap-5 lg:max-w-5xl lg:grid-cols-[minmax(0,1fr)_17rem]">
          <DaysLeftCard shelf={shelf} needs={needs} />
          <RateDonut rate={current.rate} target={target} />
        </div>

        {/* the week, in money */}
        <section
          aria-labelledby="money"
          className="rounded-[1.75rem] bg-ink p-5 text-white shadow-lg lg:p-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="money" className="font-display text-lg font-extrabold">
              Your week, day by day
            </h2>
            <p className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-white/70">
              <span>
                <span className="text-[#ff5a3c]">━</span> Thrown away
              </span>
              <span>
                <span className="text-gain">━</span> Could have been saved
              </span>
            </p>
          </div>
          <div className="mt-6">
            <WasteChart days={today.days} />
          </div>
        </section>

        <div className="grid items-stretch gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_23rem]">
          <Card
            id="weeks"
            className="h-full"
            title="Getting better?"
            info="The share of what you bought that went in the bin, week by week. Under the dashed line means you hit your target."
          >
            <div className="relative mt-6 flex h-40 items-end gap-3">
              <div
                className="absolute inset-x-0 border-t-2 border-dashed border-ink/40"
                style={{ bottom: `${(target / maxRate) * 100}%` }}
                aria-hidden
              >
                <span className="absolute -top-6 right-0 rounded-full bg-ink px-2 py-0.5 text-[11px] font-semibold text-scan">
                  target {fmtPct(target)}
                </span>
              </div>
              {series.map((s) => (
                <div
                  key={s.weekStart.toISOString()}
                  className="flex flex-1 flex-col items-center justify-end self-stretch"
                >
                  <span className="mb-1 text-xs font-bold tabular-nums">
                    {fmtPct(s.rate)}
                  </span>
                  <div
                    className={`w-full max-w-16 rounded-xl ${s.isCurrent ? "bg-lime" : s.rate !== null && s.rate <= target ? "bg-ink" : "bg-ink/20"}`}
                    style={{ height: `${((s.rate ?? 0) / maxRate) * 100}%` }}
                  />
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-3">
              {series.map((s, i) => (
                <span
                  key={i}
                  className="flex-1 text-center text-[11px] text-ink-soft"
                >
                  {weekLabel(s.weekStart, i, series.length)}
                </span>
              ))}
            </div>
          </Card>

          <Card
            id="where"
            className="h-full"
            title="What went in the bin"
            info="Kilos of each product thrown away this week, with what that food cost."
          >
            {byKg.length === 0 ? (
              <p className="text-sm text-ink-soft">
                Nothing wasted yet this week.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {byKg.map((p) => (
                  <li
                    key={p.ingredientId}
                    className="grid grid-cols-[1.75rem_6.5rem_1fr_4rem] items-center gap-2 text-sm"
                  >
                    <FoodIcon name={p.name} size={24} />
                    <span className="truncate font-medium">{p.name}</span>
                    <span className="h-2.5 rounded-full bg-row">
                      <span
                        className="block h-2.5 rounded-full bg-ink"
                        style={{ width: `${(p.wastedKg / maxKg) * 100}%` }}
                      />
                    </span>
                    <span className="text-right leading-tight tabular-nums">
                      <span className="block font-semibold">{fmtKg(p.wastedKg)}</span>
                      <span className="block text-[11px] text-ink-soft">{fmtEur(p.wastedCost)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <BinLog entries={recent} show={4} className="h-full" />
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
