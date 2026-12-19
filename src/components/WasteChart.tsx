"use client";

import { useState } from "react";

export type ChartDay = { day: string; wasted: number; saveable: number; wastedKg: number; saveableKg: number };

const W = 720;
const H = 220;
const PAD = { l: 8, r: 8, t: 24, b: 28 };

const kg = (n: number) => `${n.toFixed(1)} kg`;
const dayName = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Europe/Madrid", weekday: "short" });

/** Smooth line through the points (Catmull-Rom turned into cubic Béziers). */
function smooth(pts: Array<[number, number]>) {
  if (pts.length < 2) return "";
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i - 1] ?? pts[i];
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    const [x3, y3] = pts[i + 2] ?? pts[i + 1];
    d += ` C${x1 + (x2 - x0) / 6},${y1 + (y2 - y0) / 6} ${x2 - (x3 - x1) / 6},${y2 - (y3 - y1) / 6} ${x2},${y2}`;
  }
  return d;
}

/** Two lines, last 7 days: red = kilos of food thrown away, lime = the part a better order or stock rotation would have saved. */
export function WasteChart({ days }: { days: ChartDay[] }) {
  const [hover, setHover] = useState<number>(days.length - 1);
  const max = Math.max(1, ...days.map((d) => d.wastedKg)) * 1.15;
  const x = (i: number) => PAD.l + (i * (W - PAD.l - PAD.r)) / Math.max(1, days.length - 1);
  const y = (v: number) => PAD.t + (1 - v / max) * (H - PAD.t - PAD.b);
  const wasted = days.map((d, i) => [x(i), y(d.wastedKg)] as [number, number]);
  const saveable = days.map((d, i) => [x(i), y(d.saveableKg)] as [number, number]);
  const h = days[hover];

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full overflow-visible"
        role="img"
        aria-label={`Food thrown away per day, last 7 days: ${days.map((d) => `${dayName(d.day)} ${kg(d.wastedKg)} (${kg(d.saveableKg)} could be saved)`).join(", ")}`}
        onMouseLeave={() => setHover(days.length - 1)}
      >
        <defs>
          <linearGradient id="saveFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#d4f23c" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#d4f23c" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1={PAD.l} x2={W - PAD.r} y1={PAD.t + f * (H - PAD.t - PAD.b)} y2={PAD.t + f * (H - PAD.t - PAD.b)} stroke="white" strokeOpacity="0.07" />
        ))}
        <line x1={x(hover)} x2={x(hover)} y1={PAD.t - 8} y2={H - PAD.b} stroke="white" strokeOpacity="0.18" strokeDasharray="3 4" />
        <path d={`${smooth(saveable)} L${x(days.length - 1)},${H - PAD.b} L${x(0)},${H - PAD.b} Z`} fill="url(#saveFill)" />
        <path d={smooth(wasted)} fill="none" stroke="#ff8a70" strokeWidth="3" strokeLinecap="round" />
        <path d={smooth(saveable)} fill="none" stroke="#d4f23c" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx={x(hover)} cy={y(h.wastedKg)} r="6" fill="#133311" stroke="#ff8a70" strokeWidth="3" />
        <circle cx={x(hover)} cy={y(h.saveableKg)} r="7" fill="#133311" stroke="#d4f23c" strokeWidth="3.5" />
        {days.map((d, i) => (
          <g key={d.day}>
            <text x={x(i)} y={H - 6} textAnchor="middle" fontSize="13" fill="white" fillOpacity={i === hover ? 0.95 : 0.45}>
              {i === days.length - 1 ? "Today" : dayName(d.day)}
            </text>
            <rect
              x={x(i) - (W - PAD.l - PAD.r) / (2 * Math.max(1, days.length - 1))}
              y={0}
              width={(W - PAD.l - PAD.r) / Math.max(1, days.length - 1)}
              height={H}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              tabIndex={0}
              aria-label={`${dayName(d.day)}: ${kg(d.wastedKg)} thrown away, ${kg(d.saveableKg)} could be saved`}
            />
          </g>
        ))}
      </svg>
      <div
        className={`pointer-events-none absolute top-0 rounded-xl bg-white px-3 py-2 text-xs whitespace-nowrap text-ink shadow-lg ${
          hover === 0 ? "" : hover === days.length - 1 ? "-translate-x-full" : "-translate-x-1/2"
        }`}
        style={{ left: `${(x(hover) / W) * 100}%` }}
      >
        <p className="font-semibold">{hover === days.length - 1 ? "Today" : dayName(h.day)}</p>
        <p>
          <span className="text-tomato">●</span> {kg(h.wastedKg)} thrown away
        </p>
        <p>
          <span className="text-basil">●</span> {kg(h.saveableKg)} could be saved
        </p>
      </div>
    </div>
  );
}
