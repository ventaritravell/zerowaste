import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import Link from "next/link";
import QRCode from "qrcode";
import { getDb } from "@/db/client";
import { getBaselineRate, getKgAvoided, getRestaurant, getWeekSeries } from "@/db/queries";
import { badgeState } from "@/domain/badge";
import { fmtKg, fmtPct } from "@/domain/format";
import { PageLoading } from "@/components/PageLoading";
import { Seal } from "./Seal";
import { ShareButton } from "./ShareButton";

// fixed spots so the server and browser draw the same confetti
const CONFETTI = [
  [8, 0, 3.6, "#c5e81e"], [18, 2.1, 5.2, "#f2c94c"], [27, 0.8, 4.4, "#e2f59b"], [39, 3.3, 6, "#c5e81e"],
  [52, 1.4, 4.8, "#ffffff"], [63, 0.3, 5.6, "#f2c94c"], [74, 2.6, 4.2, "#c5e81e"], [84, 1.1, 5, "#e2f59b"], [93, 3.8, 4.6, "#f2c94c"],
] as const;

async function siteUrl() {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

async function BadgeContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await connection();
  const db = await getDb();
  const rest = await getRestaurant(db, slug);
  if (!rest) notFound();

  const now = new Date();
  const [series, baselineRate, kgAvoided] = await Promise.all([
    getWeekSeries(db, rest.id, 4, now),
    getBaselineRate(db, rest.id),
    getKgAvoided(db, rest.id),
  ]);
  const current = series[series.length - 1];
  const badge = badgeState({ rate: current.rate, baselineRate, target: rest.targetWasteRate, kgAvoided });
  const url = `${await siteUrl()}/badge/${rest.slug}`;
  const qr = await QRCode.toString(url, { type: "svg", margin: 0, color: { dark: "#1c2426", light: "#00000000" } });
  const updated = now.toLocaleString("en-GB", { timeZone: "Europe/Madrid", dateStyle: "medium", timeStyle: "short" });

  const earned = now.toLocaleDateString("en-GB", { timeZone: "Europe/Madrid", day: "numeric", month: "short", year: "numeric" });
  const reduction = badge.reductionPct === null ? null : Math.max(0, Math.round(badge.reductionPct));

  return (
    <main className="relative min-h-dvh overflow-hidden bg-[#061006] text-white">
      {/* spotlight from above, like a stage */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[80vh] bg-[radial-gradient(ellipse_50%_60%_at_50%_0%,rgba(197,232,30,0.28),transparent_70%)]" />
      <div aria-hidden className="pointer-events-none absolute top-0 left-1/2 h-[70vh] w-[36rem] -translate-x-1/2 [mask-image:linear-gradient(to_bottom,black,transparent)] bg-[conic-gradient(from_160deg_at_50%_0%,transparent_0deg,rgba(255,255,255,0.07)_10deg,transparent_20deg,transparent_30deg,rgba(255,255,255,0.05)_40deg,transparent_50deg)]" />
      {badge.certified && (
        <div aria-hidden className="pointer-events-none absolute inset-0">
          {CONFETTI.map(([left, delay, dur, color], i) => (
            <span
              key={i}
              className="confetti absolute top-0 block h-3 w-2 rounded-[2px] shadow-[0_0_8px_currentColor]"
              style={{ left: `${left}%`, background: color, animationDelay: `${delay}s`, animationDuration: `${dur}s` }}
            />
          ))}
        </div>
      )}

      {/* way out, top corner like a phone's achievement screen */}
      <Link
        href="/"
        aria-label="Close and go back to the kitchen"
        className="absolute top-4 left-4 z-10 grid size-11 place-items-center rounded-full bg-white/10 text-2xl leading-none text-white/80 backdrop-blur-sm hover:bg-white/20 hover:text-white sm:top-6 sm:left-6"
      >
        ×
      </Link>
      <div className="relative mx-auto flex max-w-md flex-col items-center px-6 pt-16 pb-12 text-center sm:pt-14">
        <p className="text-xs tracking-[0.25em] text-white/60 uppercase">
          {rest.name} · {rest.city}
        </p>
        <div className="badge-float mt-6 drop-shadow-[0_30px_40px_rgba(0,0,0,0.6)]">
          <Seal certified={badge.certified} rateLabel={badge.rateLabel} className="h-72 w-auto sm:h-[22rem]" />
        </div>

        <p className="mt-8 font-display text-sm font-semibold text-[#f2e7b8]" style={{ letterSpacing: "0.3em" }}>{badge.certified ? "ACHIEVEMENT" : "IN PROGRESS"}</p>
        <h1 className="mt-2 font-display text-4xl font-bold sm:text-5xl">{badge.certified ? "Zero-Waste Certified" : "Not certified yet"}</h1>
        <p className="mt-4 text-lg leading-snug text-white/75">
          {badge.certified
            ? `Earned by throwing away less than ${fmtPct(rest.targetWasteRate)} of the food this kitchen buys, over the last 7 days.`
            : `Earned once this kitchen throws away less than ${fmtPct(rest.targetWasteRate)} of the food it buys. It's at ${badge.rateLabel} now.`}
        </p>
        <p className="mt-4 text-sm text-white/45">{badge.certified ? `Checked ${earned}` : `Last checked ${earned}`}</p>

        <div className="mt-8 w-full space-y-3">
          <ShareButton url={url} title={`${rest.name} · Zero-Waste`} />
          <a href="#numbers" className="block w-full rounded-full bg-white/12 py-3.5 font-bold text-white hover:bg-white/20">
            Check the numbers
          </a>
        </div>
      </div>

      <section id="numbers" aria-label="Live numbers" className="relative mx-auto max-w-3xl scroll-mt-6 px-5 pb-16">
        <dl className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-3xl border border-white/10 bg-white/5 p-5">
            <dt className="text-xs text-white/60">Food thrown away, last 7 days</dt>
            <dd className={`font-display text-4xl font-bold ${badge.certified ? "text-lime" : "text-[#ff8a73]"}`}>{badge.rateLabel}</dd>
            <dd className="text-xs text-white/50">of what it bought, by value</dd>
          </div>
          <div className="rounded-3xl border border-white/10 bg-white/5 p-5">
            <dt className="text-xs text-white/60">Less waste than week one</dt>
            <dd className="font-display text-4xl font-bold">{reduction === null ? "—" : `${reduction}%`}</dd>
            <dd className="text-xs text-white/50">week one: {fmtPct(baselineRate)}</dd>
          </div>
          <div className="rounded-3xl border border-white/10 bg-white/5 p-5">
            <dt className="text-xs text-white/60">Food never ordered</dt>
            <dd className="font-display text-4xl font-bold text-lime" style={{ textTransform: "none" }}>{fmtKg(kgAvoided)}</dd>
            <dd className="text-xs text-white/50">cut from supplier orders</dd>
          </div>
        </dl>

        <div className="mt-3 rounded-3xl border border-white/10 bg-white/5 p-5">
          <div className="flex justify-between text-xs text-white/60">
            <span>Week one {fmtPct(baselineRate)}</span>
            <span>Target {fmtPct(rest.targetWasteRate)}</span>
          </div>
          <div
            className="mt-2 h-3 rounded-full bg-white/10"
            role="progressbar"
            aria-label="Progress to target"
            aria-valuenow={Math.round(badge.progress * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="h-3 rounded-full bg-lime shadow-[0_0_12px_rgba(197,232,30,0.6)]" style={{ width: `${badge.progress * 100}%` }} />
          </div>
          <ul className="mt-5 grid grid-cols-4 gap-2">
            {series.map((s) => (
              <li key={s.weekStart.toISOString()} className="text-center text-xs">
                <span className="block text-white/50">
                  {s.isCurrent ? "Last 7 days" : s.weekStart.toLocaleDateString("en-GB", { timeZone: "Europe/Madrid", day: "numeric", month: "short" })}
                </span>
                <span className="font-semibold tabular-nums">{fmtPct(s.rate)}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_11rem]">
          <div className="rounded-3xl border border-white/10 bg-white/5 p-5">
            <h2 className="font-display text-lg font-bold">How this is checked</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-white/70">
              <li>A camera over the kitchen bin logs every throw: what it was, how much, what it cost.</li>
              <li>Deliveries are logged as they arrive. The rate is food wasted ÷ food bought, by value.</li>
              <li>It covers the last 7 days, so one quiet morning can&apos;t earn the badge.</li>
              <li>Nobody can type these numbers in. They&apos;re worked out from the logs each time this page loads.</li>
            </ul>
            <p className="mt-3 text-xs text-white/45">Last checked {updated} (Madrid time)</p>
            {slug === "verde-smoothies" && <p className="mt-1 text-xs text-white/45">Verde Smoothie Bar is the demo shop: its data is simulated and resets every morning.</p>}
          </div>
          <figure className="flex flex-col items-center justify-center rounded-3xl bg-white p-4 text-center text-ink">
            <div className="w-32" aria-label={`QR code linking to ${url}`} dangerouslySetInnerHTML={{ __html: qr }} />
            <figcaption className="mt-2 text-xs text-ink-soft">Scan to check this badge</figcaption>
          </figure>
        </div>
      </section>
    </main>
  );
}

export default function BadgePage({ params }: PageProps<"/badge/[slug]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <BadgeContent params={params} />
    </Suspense>
  );
}
