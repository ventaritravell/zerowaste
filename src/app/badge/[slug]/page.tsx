import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { getDb } from "@/db/client";
import { getBaselineRate, getKgAvoided, getRestaurant, getWeekSeries } from "@/db/queries";
import { badgeState } from "@/domain/badge";
import { fmtKg, fmtPct } from "@/domain/format";
import { PageLoading } from "@/components/PageLoading";
import { Seal } from "./Seal";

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

  return (
    <main className="mx-auto max-w-3xl px-5 py-10">
      <p className="text-center font-mono text-xs uppercase tracking-[0.25em] text-ink-soft">
        {rest.name} · {rest.city}
      </p>

      <div className="mt-6 flex justify-center">
        <Seal certified={badge.certified} rateLabel={badge.rateLabel} />
      </div>

      <h1 className="mt-6 text-center font-display text-4xl font-extrabold uppercase tracking-wide sm:text-5xl">
        {badge.certified ? "Zero-Waste Certified" : "Working toward certification"}
      </h1>
      <p className="mx-auto mt-2 max-w-lg text-center text-ink-soft">
        {badge.certified
          ? `This kitchen is throwing away less than ${fmtPct(rest.targetWasteRate)} of the food it buys, over the last 7 days.`
          : `This kitchen certifies once it throws away less than ${fmtPct(rest.targetWasteRate)} of the food it buys.`}
      </p>

      <section className="ticket mt-10 rounded-t-md px-6 pt-5" aria-label="Live numbers">
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <dt className="text-xs text-ink-soft">Food thrown away, last 7 days</dt>
            <dd className={`font-display text-4xl font-bold ${badge.certified ? "text-basil" : "text-tomato"}`}>{badge.rateLabel}</dd>
            <dd className="text-xs text-ink-soft">of what it bought, by value</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-soft">Less waste than week one</dt>
            <dd className="font-display text-4xl font-bold">
              {badge.reductionPct === null ? "—" : `${Math.max(0, Math.round(badge.reductionPct))}%`}
            </dd>
            <dd className="text-xs text-ink-soft">week one: {fmtPct(baselineRate)}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-soft">Food never ordered</dt>
            <dd className="font-display text-4xl font-bold text-basil">{fmtKg(kgAvoided)}</dd>
            <dd className="text-xs text-ink-soft">cut from supplier orders</dd>
          </div>
        </dl>

        <div className="mt-6">
          <div className="flex justify-between font-mono text-[11px] text-ink-soft">
            <span>week one {fmtPct(baselineRate)}</span>
            <span>target {fmtPct(rest.targetWasteRate)}</span>
          </div>
          <div
            className="mt-1 h-3 rounded-full bg-steel-dark/60"
            role="progressbar"
            aria-label="Progress to target"
            aria-valuenow={Math.round(badge.progress * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="h-3 rounded-full bg-lime" style={{ width: `${badge.progress * 100}%` }} />
          </div>
        </div>

        <ul className="mt-6 flex items-end gap-4">
          {series.map((s) => (
            <li key={s.weekStart.toISOString()} className="flex-1 text-center font-mono text-xs">
              <span className="block text-ink-soft">
                {s.isCurrent
                  ? "last 7 days"
                  : `w/c ${s.weekStart.toLocaleDateString("en-GB", { timeZone: "Europe/Madrid", day: "numeric", month: "short" })}`}
              </span>
              <span className="font-semibold">{fmtPct(s.rate)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-12 grid gap-8 sm:grid-cols-[1fr_160px]">
        <div>
          <h2 className="font-display text-xl font-bold uppercase tracking-wide">How this is checked</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-soft">
            <li>A camera over the kitchen bin logs every throw: what it was, how much, what it cost.</li>
            <li>Deliveries are logged as they arrive. The rate is food wasted ÷ food bought, by value.</li>
            <li>The rate covers the last 7 days of bin logs and deliveries, so a quiet Monday morning can&apos;t earn the badge on its own.</li>
            <li>Nobody can type these numbers in. They are recalculated from the logs every time this page loads.</li>
          </ul>
          <p className="mt-4 font-mono text-xs text-ink-soft">Last checked {updated} (Madrid time)</p>
          {slug === "verde-smoothies" && (
            <p className="mt-1 font-mono text-xs text-ink-soft">Verde Smoothie Bar is the demo shop: its data is simulated and resets every morning.</p>
          )}
        </div>
        <figure className="text-center">
          <div className="mx-auto w-36" aria-label={`QR code linking to ${url}`} dangerouslySetInnerHTML={{ __html: qr }} />
          <figcaption className="mt-2 font-mono text-[10px] text-ink-soft">Scan to check this badge</figcaption>
        </figure>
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
