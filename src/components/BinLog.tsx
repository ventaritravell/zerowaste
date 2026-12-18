import { fmtAmount, fmtEur } from "@/domain/format";
import { foodIcon } from "@/domain/foodIcon";

export type LogEntry = {
  id: number;
  label: string;
  kg: number;
  unit?: string;
  cost: number;
  confidence: number | null;
  source: "vision" | "manual";
  corrected: boolean;
  loggedAt: string;
};

const time = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: "Europe/Madrid", weekday: "short", hour: "2-digit", minute: "2-digit" });

const sourceLabel = (e: LogEntry) =>
  e.corrected ? "fixed by cook" : e.source === "manual" ? "by hand" : `camera ${Math.round((e.confidence ?? 0) * 100)}%`;

/** Recent throws, listed like a statement: what went in the bin and what it cost. */
export function BinLog({ entries, title = "Bin log" }: { entries: LogEntry[]; title?: string }) {
  return (
    <section className="rounded-[1.75rem] bg-white p-5 text-sm shadow-sm" aria-label={title}>
      <div className="flex items-baseline justify-between">
        <h2 className="font-display text-xl font-extrabold">{title}</h2>
        <span className="text-xs font-medium text-ink-soft">newest first</span>
      </div>
      {entries.length === 0 ? (
        <p className="py-6 text-center text-ink-soft">Nothing in the bin yet. Log a throw from the bin camera.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {entries.map((e) => (
            <li key={e.id} className="print-in flex items-center gap-3 rounded-2xl bg-row px-3 py-2.5">
              <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-2xl bg-white text-xl">
                {foodIcon(e.label)}
              </span>
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate font-semibold">
                  {e.label} <span className="font-normal text-ink-soft">· {fmtAmount(e.kg, e.unit)}</span>
                </span>
                <span className="text-xs text-ink-soft">
                  {time(e.loggedAt)} · {sourceLabel(e)}
                </span>
              </span>
              <span className={`font-semibold tabular-nums ${e.cost > 0 ? "text-ink" : "text-ink-soft"}`}>
                {e.cost > 0 ? `−${fmtEur(e.cost)}` : "—"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
