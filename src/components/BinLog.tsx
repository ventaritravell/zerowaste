import { fmtEur, fmtKg } from "@/domain/format";

export type LogEntry = {
  id: number;
  label: string;
  kg: number;
  cost: number;
  confidence: number | null;
  source: "vision" | "manual";
  corrected: boolean;
  loggedAt: string;
};

const time = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: "Europe/Madrid", weekday: "short", hour: "2-digit", minute: "2-digit" });

function SourceTag({ e }: { e: LogEntry }) {
  const label = e.corrected ? "fixed by cook" : e.source === "manual" ? "by hand" : `camera ${Math.round((e.confidence ?? 0) * 100)}%`;
  return <span className="text-[10px] uppercase tracking-wider text-ink-soft">{label}</span>;
}

/** Recent throws printed like a kitchen order ticket. */
export function BinLog({ entries, title = "Bin log" }: { entries: LogEntry[]; title?: string }) {
  return (
    <section className="ticket rounded-t-md px-5 pt-4 font-mono text-sm" aria-label={title}>
      <div className="flex items-baseline justify-between">
        <h2 className="font-display text-lg font-bold uppercase tracking-wide">{title}</h2>
        <span className="text-[11px] text-ink-soft">newest first</span>
      </div>
      <div className="ticket-rule mt-2" />
      {entries.length === 0 ? (
        <p className="py-6 text-center text-ink-soft">Nothing in the bin yet. Log a throw from the bin camera.</p>
      ) : (
        <ul>
          {entries.map((e) => (
            <li key={e.id} className="print-in flex items-start gap-3 border-b border-dashed border-steel-dark/70 py-2 last:border-0">
              <span className="w-20 shrink-0 text-[11px] leading-5 text-ink-soft">{time(e.loggedAt)}</span>
              <span className="flex-1 leading-5">
                {e.label} <span className="text-ink-soft">· {fmtKg(e.kg)}</span>
                <br />
                <SourceTag e={e} />
              </span>
              <span className={`leading-5 font-semibold ${e.cost > 0 ? "text-tomato" : "text-ink-soft"}`}>
                {e.cost > 0 ? `−${fmtEur(e.cost)}` : "—"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
