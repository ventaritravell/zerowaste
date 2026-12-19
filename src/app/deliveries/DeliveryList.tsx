"use client";

import Link from "next/link";
import { useState } from "react";
import { FoodIcon } from "@/components/FoodIcon";
import { Pill } from "@/components/ui";

export type ListRow = {
  key: string;
  day: string; // "18"
  month: string; // "DEC"
  weekday: string; // "Fri"
  products: string[];
  summary: string; // "Oat milk · 3 L" or "13 products"
  supplier: string;
  status: string;
  booked: boolean;
  total: string;
};

/** How many deliveries show before "See all". */
const FOLDED = 6;

/**
 * Every delivery as a row: a date tile, what came, where from. Search filters by product or supplier.
 * Only the newest few show until "See all"; a search, or the delivery that's open, always shows.
 */
export function DeliveryList({ rows, selected }: { rows: ListRow[]; selected: string | null }) {
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const needle = q.trim().toLowerCase();
  const matches = needle ? rows.filter((r) => r.supplier.toLowerCase().includes(needle) || r.products.some((p) => p.toLowerCase().includes(needle))) : rows;
  const folds = !needle && rows.length > FOLDED;
  const shown = folds && !all ? matches.filter((r, i) => i < FOLDED || r.key === selected) : matches;
  return (
    <section aria-labelledby="all-h" className="rounded-[1.75rem] bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <h2 id="all-h" className="font-display text-lg font-extrabold">
          All deliveries
        </h2>
        <span className="text-xs text-ink-soft">{rows.length} in the last weeks</span>
      </div>
      <label className="mt-3 flex items-center gap-2 rounded-xl bg-row px-3 py-2 text-sm">
        <span className="sr-only">Search a product or supplier</span>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search a product or supplier"
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-soft"
        />
        <svg viewBox="0 0 24 24" aria-hidden className="size-4 text-ink-soft">
          <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="m16 16 4.5 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </label>
      {shown.length === 0 ? (
        <p className="py-8 text-center text-sm text-ink-soft">No delivery with “{q}”.</p>
      ) : (
        <ul className="mt-3 space-y-1">
          {shown.map((r) => {
            const active = r.key === selected;
            return (
              <li key={r.key}>
                <Link
                  href={`/deliveries?d=${encodeURIComponent(r.key)}`}
                  scroll={false}
                  aria-current={active ? "true" : undefined}
                  className="flex items-center gap-3 rounded-2xl p-2 hover:bg-row aria-[current]:bg-lime-soft"
                >
                  <span className={`grid size-12 shrink-0 place-items-center rounded-xl leading-none ${r.booked ? "bg-lime text-white" : "bg-ink text-white"}`}>
                    <span className="text-center">
                      <span className="block font-display text-lg font-bold">{r.day}</span>
                      <span className="block text-[10px] font-semibold tracking-wider">{r.month}</span>
                    </span>
                  </span>
                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="flex items-center gap-1.5">
                      <span className="font-semibold">{r.weekday}</span>
                      <span className="flex -space-x-1">
                        {r.products.slice(0, 4).map((p) => (
                          <FoodIcon key={p} name={p} size={18} />
                        ))}
                      </span>
                    </span>
                    <span className="block truncate text-xs text-ink-soft">
                      {r.summary} · {r.supplier}
                    </span>
                  </span>
                  <span className="hidden flex-col items-end gap-1 sm:flex">
                    {r.booked ? <Pill tone="lime">Booked</Pill> : <Pill tone="grey">{r.status}</Pill>}
                    <span className="text-xs font-semibold tabular-nums">{r.total}</span>
                  </span>
                  <span aria-hidden className="text-ink-soft">
                    ›
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {folds && (
        <button
          type="button"
          onClick={() => setAll((a) => !a)}
          aria-expanded={all}
          className="mt-3 w-full rounded-full bg-row py-2.5 text-sm font-semibold hover:bg-steel-dark"
        >
          {all ? "Show fewer" : `See all ${rows.length} deliveries`}
        </button>
      )}
    </section>
  );
}
