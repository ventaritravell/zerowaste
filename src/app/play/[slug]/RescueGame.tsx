"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FoodIcon } from "@/components/FoodIcon";
import { KIDS_FOODS, type GameAction, type KidsFood } from "@/domain/kidsFacts";
import { act, BIN_MS, FRESH_MS, newGame, OLD_MS, ROUND_MS, stageOf, tick, type GameState, type Stage } from "@/domain/rescueGame";

const FOOD = new Map(KIDS_FOODS.map((f) => [f.id, f]));
const food = (id: string) => FOOD.get(id) as KidsFood;

const ACTIONS: { id: GameAction; label: string; icon: string; hint: string }[] = [
  { id: "eat", label: "Eat", icon: "😋", hint: "while it's fresh" },
  { id: "cook", label: "Cook", icon: "🍳", hint: "when it's getting old" },
  { id: "freeze", label: "Freeze", icon: "❄️", hint: "to keep it for later" },
  { id: "compost", label: "Compost", icon: "🌱", hint: "only when it's spoiled" },
];

const STAGE_LOOK: Record<Stage, { label: string; filter: string; card: string }> = {
  fresh: { label: "Fresh", filter: "none", card: "bg-white" },
  old: { label: "Getting old", filter: "saturate(0.55) sepia(0.35)", card: "bg-[#fff6dc]" },
  spoiled: { label: "Spoiled", filter: "grayscale(0.6) sepia(0.5) hue-rotate(40deg) brightness(0.85)", card: "bg-[#e7ecd9]" },
};

const RESULT_TEXT = {
  eaten: "Yum!",
  rescued: "Rescued!",
  composted: "Good: back to the soil",
  wasted: "Oh no, that went in the bin",
  "too-late": "Too late for that",
} as const;

type Phase = "start" | "play" | "end";

function readBest(key: string): number | null {
  try {
    const v = window.localStorage.getItem(key);
    const n = v === null ? NaN : Number(v);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null; // storage blocked (school-managed device, strict privacy settings)
  }
}

function writeBest(key: string, score: number) {
  try {
    window.localStorage.setItem(key, String(score));
  } catch {
    /* storage blocked: the best score just isn't kept */
  }
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function RescueGame({ slug }: { slug: string }) {
  const [phase, setPhase] = useState<Phase>("start");
  const [game, setGame] = useState<GameState>(() => newGame(1));
  const [selected, setSelected] = useState<number | null>(null);
  const [toast, setToast] = useState<{ foodId: string; text: string; n: number } | null>(null);
  const [best, setBest] = useState<number | null>(null);
  const bestKey = `kz-play-best-${slug}`;

  useEffect(() => {
    setBest(readBest(bestKey));
  }, [bestKey]);

  // the clock: one tick per animation frame, capped so a hidden tab doesn't jump ahead
  useEffect(() => {
    if (phase !== "play") return;
    let last = performance.now();
    let acc = 0;
    let raf = requestAnimationFrame(function frame(now) {
      acc += Math.min(250, now - last);
      last = now;
      if (acc >= 100) {
        const dt = acc;
        acc = 0;
        setGame((g) => tick(g, dt));
      }
      raf = requestAnimationFrame(frame);
    });
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  useEffect(() => {
    if (phase === "play" && game.over) {
      setPhase("end");
      setSelected(null);
      if (best === null || game.score > best) {
        setBest(game.score);
        writeBest(bestKey, game.score);
      }
    }
  }, [phase, game.over, game.score, best, bestKey]);

  // keyboard players keep their place: if focus fell off a food that's gone, move it to the next food
  const shelfRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (phase !== "play") return;
    const shelf = shelfRef.current;
    if (!shelf) return;
    const active = document.activeElement;
    if (active && active !== document.body && document.contains(active)) return;
    const next = shelf.querySelector<HTMLButtonElement>("button");
    (next ?? shelf).focus({ preventScroll: true });
  }, [game.items, phase]);

  // drop the selection when that food is gone
  useEffect(() => {
    if (selected !== null && !game.items.some((i) => i.key === selected)) setSelected(null);
  }, [game.items, selected]);

  // a fact card for each food the player handles (not for food that went in the bin by itself)
  const shown = useRef(0);
  const outcomeCount = game.outcomes.length;
  useEffect(() => {
    if (outcomeCount < shown.current) shown.current = 0; // a new game
    const fresh = game.outcomes.slice(shown.current);
    shown.current = outcomeCount;
    const mine = fresh.filter((o) => o.action !== "binned").pop();
    if (mine) setToast((t) => ({ foodId: mine.foodId, text: RESULT_TEXT[mine.result], n: (t?.n ?? 0) + 1 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when an outcome is added, not on every tick
  }, [outcomeCount]);
  const toastN = toast?.n;
  useEffect(() => {
    if (toastN === undefined) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toastN]);

  const doAction = useCallback((key: number | null, action: GameAction) => {
    if (key === null) return;
    setGame((g) => act(g, key, action));
    setSelected(null);
  }, []);

  // keys 1–4 act on the chosen food
  useEffect(() => {
    if (phase !== "play") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const n = Number(e.key);
      if (n >= 1 && n <= 4) doAction(selected, ACTIONS[n - 1].id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, selected, doAction]);

  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (phase === "play") sectionRef.current?.scrollIntoView({ block: "start", behavior: reducedMotion() ? "auto" : "smooth" });
  }, [phase]);

  function start() {
    setGame(newGame(Date.now()));
    setSelected(null);
    setToast(null);
    setPhase("play");
  }

  if (phase === "start") {
    return (
      <section aria-labelledby="game-title" className="rounded-3xl bg-ink p-6 text-white sm:p-8">
        <h2 id="game-title" className="font-display text-4xl font-extrabold">Rescue the Food</h2>
        <p className="mt-2 text-white/75">Food is slowly going off. Save as much as you can in 2 minutes.</p>
        <ul className="mt-5 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          {ACTIONS.map((a) => (
            <li key={a.id} className="rounded-2xl bg-white/8 p-3">
              <span aria-hidden className="text-2xl">{a.icon}</span>
              <span className="mt-1 block font-bold">{a.label}</span>
              <span className="block text-white/60">{a.hint}</span>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-white/60">Tap a food, then tap what to do with it. Food left too long ends up in the bin.</p>
        <button type="button" onClick={start} className="mt-5 w-full rounded-full bg-lime py-4 font-display text-xl font-bold hover:bg-lime/90 focus-visible:outline-4 focus-visible:outline-scan">
          Play
        </button>
        {best !== null && <p className="mt-3 text-center text-sm text-white/60">Your best: {best} points</p>}
      </section>
    );
  }

  if (phase === "end") return <EndScreen game={game} best={best} onAgain={start} />;

  const secondsLeft = Math.ceil((ROUND_MS - game.elapsed) / 1000);
  const tf = toast ? food(toast.foodId) : null;

  return (
    <section ref={sectionRef} aria-label="Rescue the Food" className="scroll-mt-2 rounded-3xl bg-ink p-4 text-white sm:p-6">
      <div className="flex items-center justify-between font-display text-lg font-bold tabular-nums">
        <span role="timer" aria-label={`${secondsLeft} seconds left`}>⏱ {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}</span>
        <span>{game.score} points</span>
      </div>

      <div className="mt-3 rounded-2xl bg-[#dfe7f2] p-3 text-ink">
        <ul ref={shelfRef} tabIndex={-1} aria-label="Food on the shelf" className="grid min-h-[17rem] grid-cols-2 content-start gap-3 outline-none">
          {game.items.map((i) => {
            const f = food(i.foodId);
            const stage = stageOf(i.age);
            const look = STAGE_LOOK[stage];
            const left = stage === "spoiled" ? 1 - (i.age - OLD_MS) / (BIN_MS - OLD_MS) : 1 - i.age / OLD_MS;
            const isSel = selected === i.key;
            return (
              <li key={i.key} className="food-pop">
                <button
                  type="button"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData("text/plain", String(i.key));
                    setSelected(i.key);
                  }}
                  onClick={() => setSelected(isSel ? null : i.key)}
                  aria-pressed={isSel}
                  aria-label={`${f.name}, ${look.label.toLowerCase()}`}
                  className={`relative flex w-full flex-col items-center rounded-2xl p-3 shadow-sm transition ${look.card} ${isSel ? "ring-4 ring-lime" : "ring-1 ring-ink/10"} focus-visible:outline-4 focus-visible:outline-scan`}
                >
                  <span style={{ filter: look.filter }} className={stage === "spoiled" ? "food-wobble" : ""}>
                    <FoodIcon name={f.name} size={64} />
                  </span>
                  {stage === "spoiled" && (
                    <span aria-hidden className="pointer-events-none absolute top-6 left-1/2 flex -translate-x-1/2 gap-3">
                      <span className="size-2 rounded-full bg-[#5d7042]/70" />
                      <span className="mt-4 size-1.5 rounded-full bg-[#5d7042]/70" />
                      <span className="mt-1 size-2.5 rounded-full bg-[#5d7042]/60" />
                    </span>
                  )}
                  <span className="mt-1 font-bold">{f.name}</span>
                  <span className={`text-xs font-semibold ${stage === "fresh" ? "text-basil" : stage === "old" ? "text-[#a46a00]" : "text-tomato"}`}>{look.label}</span>
                  <span className="mt-1.5 h-1.5 w-full rounded-full bg-ink/10">
                    <span
                      className={`block h-1.5 rounded-full ${stage === "fresh" ? "bg-basil" : stage === "old" ? "bg-[#e0a100]" : "bg-tomato"}`}
                      style={{ width: `${Math.max(0, Math.min(1, stage === "fresh" ? left : stage === "old" ? 1 - (i.age - FRESH_MS) / (OLD_MS - FRESH_MS) : left)) * 100}%` }}
                    />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

      </div>

      <div className="mt-3 grid grid-cols-4 gap-2">
        {ACTIONS.map((a, n) => (
          <button
            key={a.id}
            type="button"
            disabled={selected === null}
            onClick={() => doAction(selected, a.id)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              doAction(Number(e.dataTransfer.getData("text/plain")), a.id);
            }}
            aria-keyshortcuts={String(n + 1)}
            className="flex flex-col items-center rounded-2xl bg-white/10 py-3 font-bold transition hover:bg-white/20 disabled:opacity-45 focus-visible:outline-4 focus-visible:outline-scan"
          >
            <span aria-hidden className="text-2xl">{a.icon}</span>
            {a.label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-center text-xs text-white/55">
        {selected === null ? "Tap a food first" : "Now choose what to do with it (or press 1–4)"}
      </p>

      <div aria-live="polite" className="mt-3 min-h-[8.5rem]">
        {toast && tf && (
          <div key={toast.n} className="food-pop rounded-2xl bg-white p-3 text-ink">
            <p className="font-display font-bold">{tf.name}: {toast.text}</p>
            <p className="mt-0.5 text-sm">
              {tf.fact}
              {tf.source && (
                <>
                  {" "}
                  <a href={tf.source.url} target="_blank" rel="noreferrer" className="text-ink-soft underline">Source: {tf.source.name}</a>
                </>
              )}
            </p>
            <p className="mt-0.5 text-sm text-basil">Tip: {tf.tip}</p>
          </div>
        )}
      </div>
    </section>
  );
}

function EndScreen({ game, best, onAgain }: { game: GameState; best: number | null; onAgain: () => void }) {
  const saved = game.outcomes.filter((o) => o.result === "eaten" || o.result === "rescued").length;
  const binned = game.outcomes.filter((o) => o.result === "wasted").length;
  const seen = new Map<string, number>();
  for (const o of game.outcomes) seen.set(o.foodId, (seen.get(o.foodId) ?? 0) + 1);
  const tips = [...seen.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id]) => food(id));
  const sources = [...new Map(KIDS_FOODS.filter((f) => f.source).map((f) => [f.source!.url, f.source!])).values()];

  return (
    <section aria-labelledby="end-title" className="rounded-3xl bg-ink p-6 text-white sm:p-8">
      <h2 id="end-title" className="font-display text-3xl font-extrabold">{game.score} points</h2>
      {best !== null && <p className="text-white/60">Your best: {best} points</p>}
      <dl className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-white/8 p-4">
          <dt className="text-sm text-white/65">Food saved</dt>
          <dd className="font-display text-3xl font-bold text-gain">{saved}</dd>
        </div>
        <div className="rounded-2xl bg-white/8 p-4">
          <dt className="text-sm text-white/65">Went in the bin</dt>
          <dd className="font-display text-3xl font-bold text-tomato">{binned}</dd>
        </div>
      </dl>
      {tips.length > 0 && (
        <>
          <h3 className="mt-6 font-display text-xl font-bold">Try this at home</h3>
          <ul className="mt-2 space-y-2">
            {tips.map((f) => (
              <li key={f.id} className="flex items-center gap-3 rounded-2xl bg-white p-3 text-ink">
                <FoodIcon name={f.name} size={40} />
                <span className="text-sm">{f.tip}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" onClick={onAgain} className="mt-6 w-full rounded-full bg-lime py-4 font-display text-xl font-bold hover:bg-lime/90 focus-visible:outline-4 focus-visible:outline-scan">
        Play again
      </button>
      <p className="mt-4 text-xs text-white/50">
        Numbers about food at home come from{" "}
        {sources.map((s, i) => (
          <span key={s.url}>
            {i > 0 && " and "}
            <a href={s.url} target="_blank" rel="noreferrer" className="underline">{s.name}</a>
          </span>
        ))}
        .
      </p>
    </section>
  );
}
