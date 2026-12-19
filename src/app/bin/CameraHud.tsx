"use client";

import { useEffect, useState } from "react";
import { fmtClock } from "./overlay";

/** Thin camcorder frame: corner brackets, a hairline border and a small crosshair. */
export function Viewfinder({ recording }: { recording: boolean }) {
  const corner = "absolute size-8 border-white/85";
  return (
    <div aria-hidden className="pointer-events-none absolute inset-4 sm:inset-6">
      <div className="absolute inset-0 border border-white/15" />
      <span className={`${corner} top-0 left-0 border-t-[1.5px] border-l-[1.5px]`} />
      <span className={`${corner} top-0 right-0 border-t-[1.5px] border-r-[1.5px]`} />
      <span className={`${corner} bottom-0 left-0 border-b-[1.5px] border-l-[1.5px]`} />
      <span className={`${corner} right-0 bottom-0 border-r-[1.5px] border-b-[1.5px]`} />
      {/* crosshair */}
      <span className="absolute top-1/2 left-1/2 h-px w-6 -translate-x-1/2 bg-white/60" />
      <span className="absolute top-1/2 left-1/2 h-6 w-px -translate-y-1/2 bg-white/60" />
      <span className="absolute bottom-3 left-3 hidden font-robot text-[11px] tracking-widest text-white/70 md:block">
        {recording ? "AUTO · 1080P · 30FPS" : "STANDBY · 1080P"}
      </span>
    </div>
  );
}

/** Top-left status: a blinking red dot, REC and the running time while auto-log is on. */
export function RecBadge({ recording, since }: { recording: boolean; since: number | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [recording]);
  return (
    <div className="flex items-center gap-2 rounded-md bg-black/45 px-2.5 py-1 font-robot text-sm tracking-[0.2em] text-white backdrop-blur-sm" role="status">
      {recording ? (
        <>
          <span aria-hidden className="rec-blink size-3 rounded-full bg-[#ff2d2d] shadow-[0_0_10px_#ff2d2d]" />
          <span>REC</span>
          <span className="tabular-nums text-white/85">{fmtClock(since ? Math.max(0, now - since) : 0)}</span>
        </>
      ) : (
        <>
          <span aria-hidden className="size-3 rounded-full border border-white/70" />
          <span className="text-white/80">STBY</span>
        </>
      )}
    </div>
  );
}

export type Readout = { key: string; lines: Array<[label: string, value: string]> };

const CHAR_MS = 22;

/** One throw typed out letter by letter in robot type: name, weight, the box it came from, price. */
export function RoboReadout({ readout }: { readout: Readout }) {
  const full = readout.lines.map(([l, v]) => `${l.padEnd(7, ".")}.. ${v}`);
  const total = full.reduce((s, l) => s + l.length, 0);
  // only ever shown after a throw, in the browser: reduced-motion users get the whole text at once
  const [shown, setShown] = useState(() => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? total : 0));
  useEffect(() => {
    const t = setInterval(() => setShown((n) => (n >= total ? n : n + 1)), CHAR_MS);
    return () => clearInterval(t);
  }, [total]);

  // where each line starts in the whole typed text
  const starts = full.map((_, i) => full.slice(0, i).reduce((s, l) => s + l.length, 0));
  return (
    <div className="w-[min(22rem,80vw)] border border-lime/70 bg-black/60 p-3 font-robot text-[13px] leading-relaxed tracking-wider text-lime uppercase shadow-[0_0_24px_rgb(197_232_30/0.15)] backdrop-blur-sm sm:text-sm">
      <p className="mb-1 flex items-center justify-between text-[11px] text-lime/70">
        <span>&gt; THROW DETECTED</span>
        <span className="rec-blink">█</span>
      </p>
      <p className="sr-only">{readout.lines.map(([l, v]) => `${l}: ${v}`).join(", ")}</p>
      <div aria-hidden>
        {full.map((line, i) => {
          const part = line.slice(0, Math.max(0, shown - starts[i]));
          return (
            <p key={i} className="min-h-[1.5em] whitespace-pre">
              {part}
            </p>
          );
        })}
      </div>
    </div>
  );
}
