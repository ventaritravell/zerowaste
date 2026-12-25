import { isScrap } from "@/vision/match";
import { shiftMonth } from "./week";

export type MonthTotal = { monthStart: Date; kg: number; isCurrent: boolean };

export type MonthHeadline =
  | { kind: "none" }
  | { kind: "cut" | "more" | "same"; kg: number; month: Date; prev: Date };

/** Food thrown away (kg, trim left out) in each of the last `months` calendar months, oldest first. */
export function monthTotals(logs: { at: Date; kg: number; label: string }[], now: Date, months: number): MonthTotal[] {
  const starts = Array.from({ length: months + 1 }, (_, i) => shiftMonth(now, i - (months - 1)));
  return starts.slice(0, months).map((start, i) => {
    const end = starts[i + 1];
    const kg = logs
      .filter((l) => l.at >= start && l.at < end && !isScrap(l.label))
      .reduce((n, l) => n + l.kg, 0);
    return { monthStart: start, kg: Math.round(kg * 10) / 10, isCurrent: i === months - 1 };
  });
}

/** How the last full month compares with the one before; the month still going on is never used. */
export function monthHeadline(totals: MonthTotal[]): MonthHeadline {
  const full = totals.filter((t) => !t.isCurrent);
  if (full.length < 2) return { kind: "none" };
  const [prev, last] = full.slice(-2);
  if (prev.kg <= 0 || last.kg <= 0) return { kind: "none" };
  const diff = Math.round((prev.kg - last.kg) * 10) / 10;
  const kind = Math.abs(diff) < 0.5 ? "same" : diff > 0 ? "cut" : "more";
  return { kind, kg: Math.abs(diff), month: last.monthStart, prev: prev.monthStart };
}
