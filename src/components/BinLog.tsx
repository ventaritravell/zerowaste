"use client";

import { useState } from "react";
import { fmtAmount, fmtEur } from "@/domain/format";
import { FoodIcon } from "./FoodIcon";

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
  new Date(iso).toLocaleString("en-GB", {
    timeZone: "Europe/Madrid",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

const sourceLabel = (e: LogEntry) =>
  e.corrected
    ? "fixed by cook"
    : e.source === "manual"
      ? "by hand"
      : `camera ${Math.round((e.confidence ?? 0) * 100)}%`;

/**
 * Recent throws, listed like a statement: what went in the bin and what it cost.
 * `show` limits the list to the newest few, with a See more button for the rest.
 */
export function BinLog({
  entries,
  title = "Bin log",
  show,
  className = "",
}: {
  entries: LogEntry[];
  title?: string;
  show?: number;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const limited = show !== undefined && entries.length > show && !open;
  const visible = limited ? entries.slice(0, show) : entries;
  return (
    <section
      className={`flex flex-col rounded-[1.75rem] bg-white p-5 text-sm shadow-sm ${className}`}
      aria-label={title}
    >
      <div className="flex items-center justify-between">
        <h2 className="font-display text-lg font-extrabold">{title}</h2>
        <span className="text-xs font-medium text-ink-soft">Newest first</span>
      </div>
      {entries.length === 0 ? (
        <p className="py-6 text-center text-ink-soft">
          Nothing in the bin yet. Log a throw from the bin camera.
        </p>
      ) : (
        <>
          <ul className="mt-3 mb-3 space-y-2">
            {visible.map((e) => (
              <li
                key={e.id}
                className="print-in flex items-center gap-3 rounded-2xl bg-row px-3 py-2"
              >
                <span
                  aria-hidden
                  className="grid size-9 shrink-0 place-items-center rounded-xl bg-white"
                >
                  <FoodIcon name={e.label} size={24} />
                </span>
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="block truncate font-semibold">
                    {e.label}{" "}
                    <span className="font-normal text-ink-soft">
                      · {fmtAmount(e.kg, e.unit)}
                    </span>
                  </span>
                  <span className="text-xs text-ink-soft">
                    {time(e.loggedAt)} · {sourceLabel(e)}
                  </span>
                </span>
                <span
                  className={`font-semibold tabular-nums ${e.cost > 0 ? "text-ink" : "text-ink-soft"}`}
                >
                  {e.cost > 0 ? `−${fmtEur(e.cost)}` : "—"}
                </span>
              </li>
            ))}
          </ul>
          {show !== undefined && entries.length > show && (
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              className="mt-auto w-full rounded-full border border-ink/15 py-2 text-sm font-semibold hover:border-ink/40"
            >
              {open ? "Show less" : `See more (${entries.length - show})`}
            </button>
          )}
        </>
      )}
    </section>
  );
}
