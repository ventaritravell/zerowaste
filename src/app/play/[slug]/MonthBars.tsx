import type { MonthTotal } from "@/domain/monthStats";

const monthName = (d: Date, month: "short" | "long" = "short") =>
  d.toLocaleDateString("en-GB", { timeZone: "Europe/Madrid", month });

/** One bar per month: how much food went in the school's bin. */
export function MonthBars({ months }: { months: MonthTotal[] }) {
  const max = Math.max(1, ...months.map((m) => m.kg));
  return (
    <ol className="grid grid-cols-4 items-end gap-3" aria-label="Food in the bin each month">
      {months.map((m) => (
        <li key={m.monthStart.toISOString()} className="flex flex-col items-center gap-1.5">
          <span className="font-display text-lg font-bold tabular-nums">{m.kg.toLocaleString("en-GB")} kg</span>
          <span className="flex h-32 w-full items-end rounded-2xl bg-white/70">
            <span
              className={`block w-full rounded-2xl ${m.isCurrent ? "bg-scan" : "bg-lime"}`}
              style={{ height: `${Math.max(4, (m.kg / max) * 100)}%` }}
            />
          </span>
          <span className="text-sm font-semibold">
            {monthName(m.monthStart)}
            {m.isCurrent && <span className="font-normal text-ink-soft"> · so far</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

export { monthName };
