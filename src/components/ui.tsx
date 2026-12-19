import Link from "next/link";
import type { ReactNode } from "react";

/** A small ⓘ that shows its explanation on hover or keyboard focus (and tap, which focuses it). Its box sits under the nearest positioned parent: the card header. */
export function Info({ children }: { children: ReactNode }) {
  return (
    <span className="group inline-flex align-middle">
      <button
        type="button"
        aria-label="What is this?"
        className="grid size-5 place-items-center rounded-full border border-ink/20 text-[11px] font-bold text-ink-soft hover:border-ink/50 focus-visible:outline-2 focus-visible:outline-basil"
      >
        i
      </button>
      <span
        role="tooltip"
        className="pointer-events-none invisible absolute top-full left-0 z-20 mt-2 w-full max-w-xs rounded-xl bg-ink px-3 py-2 text-xs leading-snug font-normal text-white opacity-0 shadow-lg transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
      >
        {children}
      </span>
    </span>
  );
}

type Tone = "red" | "amber" | "green" | "grey" | "lime";
const PILL: Record<Tone, string> = {
  red: "bg-tomato-soft text-tomato",
  amber: "bg-[#fff1cc] text-[#8a5a00]",
  green: "bg-[#e4f3d8] text-basil",
  grey: "bg-row text-ink-soft",
  lime: "bg-lime text-white",
};
const DOT: Record<Tone, string> = {
  red: "bg-tomato",
  amber: "bg-[#e0a21a]",
  green: "bg-basil",
  grey: "bg-ink/30",
  lime: "bg-ink",
};

/** A status in words, with a coloured dot, like "Ready" or "Running out". */
export function Pill({ tone, children, className = "" }: { tone: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${PILL[tone]} ${className}`}>
      <span aria-hidden className={`size-1.5 rounded-full ${DOT[tone]}`} />
      {children}
    </span>
  );
}

/** One number with a picture and a short label: the row of tiles at the top of a page. */
export function StatTile({
  icon,
  label,
  value,
  note,
  tone = "white",
}: {
  icon: string;
  label: string;
  value: ReactNode;
  note?: ReactNode;
  tone?: "white" | "dark";
}) {
  const dark = tone === "dark";
  return (
    <div className={`flex min-w-0 flex-col rounded-[1.5rem] p-4 shadow-sm ${dark ? "bg-ink text-white" : "bg-white"}`}>
      <div className="flex items-start justify-between gap-2">
        <p className={`text-sm font-medium ${dark ? "text-white/75" : "text-ink-soft"}`}>{label}</p>
        <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${dark ? "bg-white/10" : "bg-row"}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/food/${icon}.png`} alt="" className="size-7" />
        </span>
      </div>
      <p className="mt-1 font-display text-3xl font-black tracking-tight tabular-nums">{value}</p>
      {note && <p className={`mt-1 text-xs ${dark ? "text-white/70" : "text-ink-soft"}`}>{note}</p>}
    </div>
  );
}

/** The one card style: a title on the left, an optional ⓘ, and an optional link on the right. */
export function Card({
  id,
  title,
  info,
  action,
  count,
  children,
  className = "",
}: {
  id: string;
  title: string;
  info?: ReactNode;
  action?: { href: string; label: string };
  count?: number;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section aria-labelledby={id} className={`rounded-[1.75rem] bg-white p-5 shadow-sm ${className}`}>
      <div className="relative flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <h2 id={id} className="truncate font-display text-lg font-extrabold">
            {title}
          </h2>
          {count !== undefined && (
            <span className="grid h-6 min-w-6 place-items-center rounded-full bg-tomato px-1.5 text-xs font-bold text-white">{count}</span>
          )}
          {info && <Info>{info}</Info>}
        </div>
        {action && (
          <Link href={action.href} className="shrink-0 text-sm font-semibold text-basil hover:underline">
            {action.label} →
          </Link>
        )}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}
