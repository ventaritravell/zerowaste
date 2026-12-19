import Link from "next/link";
import { fmtKg } from "@/domain/format";
import { TelegramGlyph } from "@/components/TelegramGlyph";

export type OrderChange = { supplier: string; name: string; pct: number };

/** Where the AI's order comes from: what the kitchen already records. */
const SOURCES = [
  { icon: "/food/shopping-cart.png", label: "Past orders" },
  { icon: "/food/wastebasket.png", label: "Bin camera" },
  { icon: "/food/banana.png", label: "Your shelf" },
];

function Step({ n, verb, dark = false }: { n: number; verb: string; dark?: boolean }) {
  return (
    <p className={`font-mono text-[11px] tracking-wide uppercase ${dark ? "text-scan" : "text-lime"}`}>
      {n} · {verb}
    </p>
  );
}

function Arrow() {
  return (
    <li aria-hidden className="hidden items-center sm:flex">
      <span className="ai-flow h-0.5 w-6 rounded-full" />
      <span className="-ml-0.5 text-sm leading-none text-lime">▸</span>
    </li>
  );
}

/**
 * Explains the order autopilot as three steps: the AI reads past orders, the bin and the shelf,
 * predicts next week, and sends each supplier their order in the chat. Ends in one button: connect
 * the chat, or, once it's connected, review and send.
 */
export function OrderAutopilot({
  savedKg,
  changes,
  connected,
  className = "",
}: {
  /** food the drafted orders buy less of than last week */
  savedKg: number;
  /** the biggest change in each supplier's drafted order */
  changes: OrderChange[];
  connected: boolean;
  className?: string;
}) {
  const to = changes[0]?.supplier;
  return (
    <section
      aria-labelledby="autopilot-h"
      className={`relative flex min-h-0 flex-col overflow-hidden rounded-[2rem] border-2 border-lime/20 bg-gradient-to-br from-white via-white to-lime-soft p-5 shadow-sm ${className}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-[22rem]">
          <p className="flex items-center gap-2 font-mono text-xs text-lime">
            <span aria-hidden className="ai-spark">✦</span> AI order autopilot
          </p>
          <h2 id="autopilot-h" className="mt-0.5 font-display text-2xl leading-tight">
            AI writes and sends your supplier orders
          </h2>
          <p className="mt-1 max-w-[46ch] text-sm text-ink-soft">
            Every week it reads what you bought, what you threw away and what&apos;s on your shelf, then
            orders only what you&apos;ll use.
          </p>
        </div>
        <Link
          href={connected ? "/orders#send" : "/telegram"}
          className="flex shrink-0 items-center gap-2.5 rounded-full bg-lime px-6 py-3 font-semibold text-white shadow-[0_8px_30px_rgba(51,64,255,0.4)] transition hover:scale-[1.02] hover:brightness-110"
        >
          <TelegramGlyph className="size-5" />
          {connected ? "Review & send →" : "Connect chat now →"}
        </Link>
      </div>

      <ol
        aria-label="How the AI makes your order"
        className="mt-4 grid min-h-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,0.9fr)_auto_minmax(0,1.2fr)]"
      >
        <li className="flex flex-col rounded-2xl bg-white p-3 shadow-sm ring-1 ring-ink/8">
          <Step n={1} verb="Reads" />
          <ul className="mt-1.5 grid flex-1 content-center gap-1">
            {SOURCES.map((s, i) => (
              <li
                key={s.label}
                className="ai-source flex items-center gap-2 rounded-lg px-1.5 py-0.5 text-sm font-semibold"
                style={{ animationDelay: `${i * 0.5}s` }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.icon} alt="" className="size-5 shrink-0" />
                {s.label}
              </li>
            ))}
          </ul>
        </li>
        <Arrow />
        <li className="flex flex-col rounded-2xl bg-ink p-3 text-white shadow-lg">
          <Step n={2} verb="Predicts" dark />
          <div className="flex flex-1 flex-col justify-center">
            <p className="font-display text-4xl leading-none text-gain tabular-nums">
              {savedKg > 0.05 ? `−${fmtKg(savedKg)}` : "Ready"}
            </p>
            <p className="mt-1 text-xs text-white/65">
              {savedKg > 0.05 ? "less food bought next week" : "next week's order, worked out"}
            </p>
          </div>
        </li>
        <Arrow />
        <li className="flex flex-col rounded-2xl bg-white p-3 shadow-sm ring-1 ring-ink/8">
          <Step n={3} verb="Sends" />
          <div className="flex flex-1 flex-col justify-center">
            <p className="flex items-center gap-1.5 text-xs font-semibold">
              <span aria-hidden className="grid size-5 place-items-center rounded-full bg-[#2AABEE] text-white">
                <TelegramGlyph className="size-3" />
              </span>
              {to ?? "Each supplier"}
            </p>
            <div className="mt-1.5 rounded-2xl rounded-tl-sm bg-lime-soft px-3 py-2 text-[13px] leading-snug">
              {changes.length > 0 ? (
                <>
                  <span className="text-ink-soft">Next week:</span>{" "}
                  <b className={changes[0].pct < 0 ? "text-basil" : "text-tomato"}>
                    {changes[0].name.toLowerCase()} {changes[0].pct < 0 ? "−" : "+"}
                    {Math.abs(changes[0].pct)}%
                  </b>{" "}
                  <span className="text-ink-soft">vs last week</span>
                </>
              ) : (
                <span>Here&apos;s next week&apos;s order, worked out for you.</span>
              )}
            </div>
            <p className="mt-1 text-[11px] text-ink-soft">
              {changes.length > 1
                ? `+ ${changes.length - 1} more ${changes.length === 2 ? "supplier" : "suppliers"} · replies land back here`
                : "Replies land back here."}
            </p>
          </div>
        </li>
      </ol>
    </section>
  );
}
