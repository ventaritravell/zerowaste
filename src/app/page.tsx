import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { PageLoading } from "@/components/PageLoading";
import { getDb } from "@/db/client";
import { getDashboardData } from "@/server/dashboard";
import { telegramState } from "@/server/telegram";
import { TelegramGlyph } from "@/components/TelegramGlyph";
import { SkipButton } from "./telegram/TelegramForm";
import { fmtAmount, fmtEur, fmtKg, fmtPct } from "@/domain/format";
import { co2eOf } from "@/domain/metrics";
import type { RipeSlot } from "@/domain/pantry";
import { KitchenNav } from "@/components/KitchenNav";
import { BinLog } from "@/components/BinLog";
import { AutoRefresh } from "@/components/AutoRefresh";
import { WasteChart } from "@/components/WasteChart";
import { GreenMilestone } from "@/components/GreenMilestone";
import { FoodIcon } from "@/components/FoodIcon";
import { NavIcon } from "@/components/NavIcons";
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
  "bg-[#fff6d6]",
  "bg-lime-soft",
  "bg-[#ffe9e2]",
  "bg-[#e3f1ff]",
];

function goesOff(badAt: Date, now: Date) {
  const days = (badAt.getTime() - now.getTime()) / DAY;
  if (days < 0) return "Past its best";
  if (days < 1) return "Goes off today";
  if (days < 2) return "Goes off tomorrow";
  return `Good until ${weekday(badAt)}`;
}

/** A frosted pill on the photo: a round picture, a label and one number. */
function GlassStat({
  icon,
  label,
  value,
  note,
}: {
  icon: string;
  label: string;
  value: string;
  note?: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-[1.25rem] bg-white/85 p-3 shadow-lg backdrop-blur-md sm:rounded-[1.5rem] sm:pr-5">
      <span className="hidden size-12 shrink-0 place-items-center rounded-full bg-white shadow-sm sm:grid">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/food/${icon}.png`} alt="" className="size-8" />
      </span>
      <span className="min-w-0 leading-tight">
        <span className="block text-[11px] text-ink-soft sm:truncate sm:text-xs">
          {label}
        </span>
        <span className="block font-display text-xl font-normal tabular-nums sm:text-2xl lg:text-3xl">
          {value}
        </span>
        {note && (
          <span className="block text-[11px] leading-snug text-ink-soft">
            {note}
          </span>
        )}
      </span>
    </div>
  );
}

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
      className="flex flex-col rounded-[1.75rem] bg-ink/80 p-5 text-white shadow-lg backdrop-blur-md"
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
              <rect width="4" height="4" fill={over ? "#ff8a70" : "#c5e81e"} />
              <rect width="1.5" height="4" fill="rgb(19 51 17 / 0.35)" />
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
        className={`mt-3 text-center text-sm font-semibold ${over ? "text-[#ffb3a3]" : "text-lime"}`}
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
  const [data, waState] = await Promise.all([getDashboardData(db), telegramState(db)]);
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
    perIngredient,
    today,
  } = data;
  const now = new Date();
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

      {/* the kitchen photo behind everything, tinted so the cards stay readable */}
      <div aria-hidden className="fixed inset-0 -z-10 overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/today-kitchen.webp"
          alt=""
          className="size-full scale-110 object-cover blur-[7px]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0f2a0c]/75 via-[#1d4f16]/55 to-[#0f2a0c]/80" />
      </div>

      <main className="mx-auto max-w-[84rem] space-y-5 px-4 py-6 text-ink lg:px-8 lg:py-8">
        {/* title */}
        <header className="flex flex-wrap items-center justify-between gap-4 text-white">
          <div className="flex items-center gap-4">
            <span
              aria-hidden
              className="grid size-12 place-items-center rounded-full bg-white/90 text-ink shadow-lg"
            >
              <NavIcon name="today" />
            </span>
            <div className="leading-tight">
              <h1 className="font-display text-4xl leading-none font-bold sm:text-5xl lg:text-6xl">
                {greeting(now)}, {short}
              </h1>
              <p className="mt-1 text-sm text-white/75">{dateLine}</p>
            </div>
          </div>
          <Link
            href="/orders"
            className="rounded-full bg-lime px-5 py-2.5 text-sm font-bold text-ink shadow-lg hover:brightness-95"
          >
            Fix next week&apos;s order →
          </Link>
        </header>

        {/* until the owner connects Telegram or chooses to skip it */}
        {waState === "not_started" && (
          <section className="flex flex-wrap items-center gap-4 rounded-[1.75rem] bg-white/90 p-4 shadow-sm backdrop-blur lg:max-w-4xl">
            <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[#2AABEE] text-white">
              <TelegramGlyph className="size-7" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-lg font-bold">Connect Telegram</p>
              <p className="text-sm text-ink-soft">Your own order bot: send next week&apos;s order to each supplier with one tap. About 2 minutes, once.</p>
            </div>
            <div className="flex items-center gap-2">
              <SkipButton className="rounded-full px-4 py-2.5 text-sm font-semibold text-ink-soft hover:text-ink" />
              <Link href="/telegram" className="rounded-full bg-ink px-5 py-2.5 text-sm font-bold text-white hover:bg-ink/90">
                Set it up →
              </Link>
            </div>
          </section>
        )}

        {/* three frosted pills */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3 lg:max-w-4xl">
          <GlassStat
            icon="wastebasket"
            label="Food binned · 7 days"
            value={fmtKg(weekWastedKg)}
            note={`${fmtEur(weekWasted)} of food`}
          />
          <GlassStat
            icon="seedling"
            label="Could have stayed out of the bin"
            value={fmtKg(weekSaveableKg)}
            note={`with a better order · ${fmtEur(weekSaveable)}`}
          />
          <GlassStat
            icon="leafy-green"
            label="Waste since week 1"
            value={
              reduction === null
                ? "–"
                : `${reduction > 0 ? "−" : "+"}${Math.abs(reduction)}%`
            }
            note={
              keptKg > 0.05
                ? `= ${fmtKg(keptKg)} less food binned a week`
                : undefined
            }
          />
        </div>

        {/* the main white card: waste limit used + what's ripe + log a throw */}
        <section
          aria-labelledby="budget-h"
          className="grid gap-4 rounded-[2rem] bg-white p-4 shadow-2xl lg:max-w-5xl lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:p-5"
        >
          <div className="flex items-center gap-4 rounded-[1.5rem] bg-row p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/food/wastebasket.png"
              alt=""
              className="size-24 shrink-0 drop-shadow-xl lg:size-28"
            />
            <div className="min-w-0">
              <span
                className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${usedPct <= 100 ? "bg-lime text-ink" : "bg-tomato text-white"}`}
              >
                {usedPct <= 100 ? "Under target" : "Over target"}
              </span>
              <p
                id="budget-h"
                className="mt-1 font-display text-7xl leading-none font-light tabular-nums"
              >
                {usedPct}
                <span className="text-3xl">%</span>
              </p>
              <p className="text-sm text-ink-soft">
                of your waste limit used
                <span className="block text-xs">
                  {fmtKg(weekWastedKg)} in the bin
                  {limitKg !== null && <> of ~{fmtKg(limitKg)} this week</>}
                </span>
                <span className="mt-1 block text-xs font-semibold text-basil">
                  ≈ {fmtKg(co2eOf(weekWastedKg))} CO₂e from food in the bin
                </span>
              </p>
            </div>
          </div>

          <ul
            className="grid grid-cols-2 gap-3"
            aria-label="Ripe on your schedule"
          >
            {ripe.map((c, j) => (
              <li
                key={`${c.ingredientId}-${c.arrived.toISOString()}`}
                className={`flex flex-col items-start gap-2 rounded-[1.25rem] p-3 sm:flex-row sm:items-center ${TILE_TINT[(c.ingredientId + j) % TILE_TINT.length]}`}
              >
                <FoodIcon
                  name={c.name}
                  category={c.category}
                  size={52}
                  className="shrink-0 drop-shadow-lg"
                />
                <span className="min-w-0 leading-tight">
                  <span className="block truncate font-semibold">{c.name}</span>
                  <span className="block text-xs text-ink-soft">
                    {fmtAmount(c.kg, c.unit)}
                  </span>
                  <span className="block text-[11px] font-semibold text-basil">
                    {RIPE_WORD[c.slot]}
                  </span>
                  <span className="block text-[11px] text-ink-soft">
                    {goesOff(c.badAt, now)}
                  </span>
                </span>
              </li>
            ))}
            <li className={ripe.length % 2 === 0 ? "col-span-2" : ""}>
              <Link
                href="/bin"
                className="flex h-full min-h-20 items-center justify-center gap-2 rounded-[1.25rem] bg-lime p-3 font-semibold text-ink hover:brightness-95"
              >
                <span
                  aria-hidden
                  className="grid size-8 place-items-center rounded-full border-2 border-ink text-lg leading-none"
                >
                  +
                </span>
                Log a throw
              </Link>
            </li>
          </ul>
        </section>

        {/* days left + this week's rate */}
        <div className="grid items-start gap-5 lg:max-w-5xl lg:grid-cols-[minmax(0,1fr)_17rem]">
          <DaysLeftCard shelf={shelf} needs={needs} />
          <RateDonut rate={current.rate} target={target} />
        </div>

        {/* the week, in money */}
        <section
          aria-labelledby="money"
          className="rounded-[1.75rem] bg-ink/85 p-5 text-white shadow-lg backdrop-blur-md lg:p-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="money" className="font-display text-lg font-extrabold">
              Your week, day by day
            </h2>
            <p className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-white/70">
              <span>
                <span className="text-[#ff8a70]">━</span> Thrown away
              </span>
              <span>
                <span className="text-lime">━</span> Could have been saved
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
                <span className="absolute -top-6 right-0 rounded-full bg-ink px-2 py-0.5 text-[11px] font-semibold text-lime">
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
