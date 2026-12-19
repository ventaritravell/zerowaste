"use client";

import Link from "next/link";
import { useState } from "react";
import { FoodIcon } from "./FoodIcon";
import { Pill } from "./ui";

export type ShelfItem = {
  key: string;
  name: string;
  category: string;
  amount: string;
  days: number;
};
export type NeedItem = {
  key: string;
  name: string;
  category: string;
  kind: "out" | "much" | "rotate";
  detail: string;
};

const SEGMENTS = 7;

/** One segment per day the oldest box stays good, up to a week. */
function DayBar({ days }: { days: number }) {
  const d = Math.max(0, Math.min(SEGMENTS, Math.floor(days)));
  const tone = d < 2 ? "bg-tomato" : d < 4 ? "bg-[#e0a21a]" : "bg-basil";
  return (
    <span
      className="flex gap-1"
      role="img"
      aria-label={
        d >= SEGMENTS ? "Good for a week or more" : `${d} of 7 days left`
      }
    >
      {Array.from({ length: SEGMENTS }, (_, i) => (
        // a product with 0 days left still shows one red segment, so "use today" is visible
        <span
          key={i}
          className={`h-1.5 flex-1 rounded-full ${i < Math.max(d, 1) ? tone : "bg-ink/10"}`}
        />
      ))}
    </span>
  );
}

export function DaysLeftCard({
  shelf,
  needs,
}: {
  shelf: ShelfItem[];
  needs: NeedItem[];
}) {
  const [tab, setTab] = useState<"shelf" | "needs">(
    needs.length ? "needs" : "shelf",
  );
  return (
    <section
      aria-labelledby="days-h"
      className="rounded-[1.75rem] bg-white/90 p-5 shadow-lg backdrop-blur-md"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="days-h" className="font-display text-lg font-extrabold">
            {tab === "shelf" ? "Days left" : "Needs you today"}
          </h2>
          <p className="text-xs text-ink-soft">
            {tab === "shelf"
              ? "How long the oldest box stays good"
              : "Running out or too much"}
          </p>
        </div>
        <div
          role="tablist"
          aria-label="Show"
          className="flex rounded-full bg-row p-1 text-sm"
        >
          {(
            [
              ["shelf", "Shelf"],
              ["needs", `Needs you${needs.length ? ` · ${needs.length}` : ""}`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className="rounded-full px-4 py-1.5 font-semibold text-ink-soft aria-selected:bg-lime aria-selected:text-white"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === "shelf" ? (
        <ul className="mt-4 space-y-3.5">
          {shelf.map((p) => {
            const d = Math.max(0, Math.floor(p.days));
            return (
              <li key={p.key}>
                <div className="flex items-baseline gap-2">
                  <FoodIcon
                    name={p.name}
                    category={p.category}
                    size={22}
                    className="self-center"
                  />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">
                    {p.name}{" "}
                    <span className="font-normal text-ink-soft">
                      · {p.amount}
                    </span>
                  </span>
                  <span className="text-sm tabular-nums">
                    {d >= SEGMENTS ? (
                      <b>7+</b>
                    ) : (
                      <>
                        <b>{d}</b>
                        <span className="text-ink-soft">/7 days</span>
                      </>
                    )}
                  </span>
                </div>
                <div className="mt-1.5 pl-8">
                  <DayBar days={p.days} />
                </div>
              </li>
            );
          })}
        </ul>
      ) : needs.length === 0 ? (
        <p className="mt-4 rounded-2xl bg-row p-5 text-center text-sm text-ink-soft">
          All good. Nothing is running out or piling up.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-ink/8">
          {needs.map((n) => (
            <li
              key={n.key}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-row">
                <FoodIcon name={n.name} category={n.category} size={30} />
              </span>
              <span className="min-w-0 flex-1 basis-[calc(100%-4rem)] leading-tight sm:basis-auto">
                <span className="block font-semibold">{n.name}</span>
                <span className="text-sm text-ink-soft">{n.detail}</span>
              </span>
              <span className="ml-14 flex items-center gap-2 sm:ml-0">
                {n.kind === "out" ? (
                  <Pill tone="red">Running out</Pill>
                ) : n.kind === "much" ? (
                  <Pill tone="amber">Too much</Pill>
                ) : (
                  <Pill tone="green">Oldest first</Pill>
                )}
                {n.kind !== "rotate" && (
                  <Link
                    href="/orders"
                    className="rounded-full border border-ink/15 px-3.5 py-1.5 text-sm font-semibold hover:border-ink/40"
                  >
                    {n.kind === "out" ? "Order more" : "Order less"}
                  </Link>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
