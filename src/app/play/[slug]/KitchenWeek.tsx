"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { FoodIcon } from "@/components/FoodIcon";
import { KIDS_FOODS, type KidsFood } from "@/domain/kidsFacts";
import {
  END_DAY,
  exactOrder,
  foodOf,
  handle,
  KITCHEN_FOODS,
  newWeek,
  nextDay,
  orderAccuracy,
  PAST_MONTHS,
  PAST_WEEKS,
  PEOPLE,
  placeOrder,
  SCHOOL_DAYS,
  serveLunch,
  STUDENTS,
  TEACHERS,
  weekTotals,
  type Counts,
  type KitchenFoodId,
  type KitchenWeek as Week,
  type Outcome,
  type Station,
} from "@/domain/kitchenWeek";
import { KitchenScene, type SceneApi, type SceneBatch } from "./KitchenScene";
import type { BoardData } from "./kitchenRoom";

const FACTS = new Map(KIDS_FOODS.map((f) => [f.id, f]));
const fact = (id: KitchenFoodId) => FACTS.get(id) as KidsFood;
const eur = (n: number) => `€${n.toFixed(2)}`;
const SHORT_DAY = ["Mon", "Tue", "Wed", "Thu", "Fri"];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const ONE: Record<KitchenFoodId, string> = { banana: "banana", bread: "roll", apple: "apple", milk: "carton", carrot: "carrot", tomato: "tomato" };
const unitsOf = (n: number, id: KitchenFoodId) => `${n} ${n === 1 ? ONE[id] : foodOf(id).units}`;
const ZERO = () => Object.fromEntries(KITCHEN_FOODS.map((f) => [f.id, 0])) as Counts;
/** scene ids: the week's food is 1–6, today's spoiling food 100+ */
const stockId = (id: KitchenFoodId) => KITCHEN_FOODS.findIndex((f) => f.id === id) + 1;
const SURPRISE_ID = (id: number) => 100 + id;

const STATIONS: { id: Station; label: string; icon: string }[] = [
  { id: "cook", label: "Oven", icon: "🍳" },
  { id: "compost", label: "Compost", icon: "🌱" },
  { id: "bin", label: "Bin", icon: "🗑️" },
];

function outcomeText(o: Outcome): string {
  const f = foodOf(o.foodId);
  const n = unitsOf(o.units, o.foodId);
  switch (o.result) {
    case "saved":
      return `${cap(f.recipe)}! ${cap(n)} saved (${eur(o.eur)}), and they're still lunch.`;
    case "good-compost":
      return `${cap(n)} composted for the school garden. Nobody can eat mouldy food, so that's the right place.`;
    case "too-late":
      return `Too late to cook: mouldy food can make people ill. Put it in the compost.`;
    default:
      if (o.station === "auto-bin") return `Nobody rescued the ${f.units}: ${n} went in the bin (${eur(o.eur)} wasted).`;
      if (o.station === "compost") return `${cap(n)} composted, but they could still be cooked: ${eur(o.eur)} wasted.`;
      return o.stage === "spoiled" ? `${cap(n)} in the bin: ${eur(o.eur)} wasted. Mouldy food goes in the compost.` : `${cap(n)} in the bin, but they could still be cooked: ${eur(o.eur)} wasted.`;
  }
}

/* ---------- best score, kept on this device ---------- */
function readBest(key: string): number | null {
  try {
    const n = Number(window.localStorage.getItem(key) ?? NaN);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}
function writeBest(key: string, v: number) {
  try {
    window.localStorage.setItem(key, String(v));
  } catch {
    /* storage blocked on this device */
  }
  window.dispatchEvent(new Event("kz-best"));
}
function subscribeBest(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener("kz-best", cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener("kz-best", cb);
  };
}
function subscribeFull(cb: () => void) {
  document.addEventListener("fullscreenchange", cb);
  return () => document.removeEventListener("fullscreenchange", cb);
}
const isFull = () => !!document.fullscreenElement;
const canFull = () => !!document.fullscreenEnabled;

let seq = 0;
const nextSeq = () => ++seq;

type Phase = "start" | "order" | "play" | "end";
type Toast = { id: number; text: string; tone: "good" | "bad" | "info" };

export function KitchenWeek({ slug, school, board, demo }: { slug: string; school: string; board: BoardData; demo: boolean }) {
  const [phase, setPhase] = useState<Phase>("start");
  const [week, setWeek] = useState<Week>(newWeek);
  const [draft, setDraft] = useState<Counts>(ZERO);
  const [notesOpen, setNotesOpen] = useState(false);
  const [noScene, setNoScene] = useState(false);
  const [boardView, setBoardView] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [banner, setBanner] = useState<{ id: number; text: string } | null>(null);
  const [lastOutcome, setLastOutcome] = useState<Outcome | null>(null);
  const scene = useRef<SceneApi | null>(null);
  const notesBtn = useRef<HTMLButtonElement>(null);
  const mainBtn = useRef<HTMLButtonElement>(null);
  const bestKey = `kz-kitchen-best-v4-${slug}`;
  const best = useSyncExternalStore(subscribeBest, () => readBest(bestKey), () => null);
  const full = useSyncExternalStore(subscribeFull, isFull, () => false);
  const fullOk = useSyncExternalStore(subscribeFull, canFull, () => false);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast((x) => (x?.id === toast.id ? null : x)), 5200);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner((x) => (x?.id === banner.id ? null : x)), 1900);
    return () => clearTimeout(t);
  }, [banner]);
  const say = (text: string, tone: Toast["tone"] = "info") => setToast({ id: nextSeq(), text, tone });
  const announce = (text: string) => setBanner({ id: nextSeq(), text });

  /* ---------- what the scene draws ---------- */
  const batches: SceneBatch[] = useMemo(() => {
    if (phase === "start" || phase === "order") return [];
    const list: SceneBatch[] = KITCHEN_FOODS.filter((f) => week.stock[f.id] > 0).map((f) => ({
      id: stockId(f.id),
      foodId: f.id,
      units: week.stock[f.id],
      stage: "fresh",
      batch: 0,
      note: "this week",
      highlight: false,
    }));
    const p = week.surprise;
    if (p) list.push({ id: SURPRISE_ID(p.id), foodId: p.foodId, units: p.units, stage: p.stage, batch: 1, note: p.stage === "spoiled" ? "mouldy!" : "rescue me!", highlight: true });
    return list;
  }, [week, phase]);

  /* ---------- actions ---------- */
  function start() {
    setWeek(newWeek());
    setDraft(ZERO());
    setLastOutcome(null);
    setPhase("order");
  }

  function sendOrder() {
    const next = placeOrder(week, draft);
    if (next === week) return;
    setWeek(next);
    setPhase("play");
    scene.current?.view("room");
    announce("Monday morning");
    say("Your order is here! Every crate is this week's food. Serve lunch when you're ready.");
    requestAnimationFrame(() => mainBtn.current?.focus());
  }

  function serve() {
    const next = serveLunch(week);
    if (next === week) return;
    const eaten: Partial<Record<KitchenFoodId, number>> = {};
    let fed = 0;
    const short: string[] = [];
    for (const f of KITCHEN_FOODS) {
      eaten[f.id] = next.eaten[f.id] - week.eaten[f.id];
      fed += eaten[f.id]!;
      const s = next.ranOut[f.id] - week.ranOut[f.id];
      if (s > 0) short.push(`${s} people got no ${f.name.toLowerCase()}`);
    }
    scene.current?.lunch(eaten);
    setWeek(next);
    const lunch = short.length ? `Lunch served, but ${short.join(", ")}. You ran out!` : `Lunch served: ${fed} portions, and nobody went without!`;
    say(lunch, short.length ? "bad" : "good");
    const p = next.surprise;
    if (p)
      setTimeout(() => {
        announce("Oh no!");
        say(`${unitsOf(p.units, p.foodId)} ${p.text.replace(/^\S+ /, "")}. What will you do with them? Drag them to the oven, the compost or the bin.`, "info");
      }, 2200);
  }

  function act(station: Station) {
    const next = handle(week, station);
    if (next === week) return;
    const o = next.outcomes.at(-1)!;
    if (!next.surprise && week.surprise) scene.current?.expect(SURPRISE_ID(week.surprise.id), station);
    setWeek(next);
    setLastOutcome(o);
    say(outcomeText(o), o.result === "saved" || o.result === "good-compost" ? "good" : o.result === "too-late" ? "info" : "bad");
  }

  function drop(id: number, station: Station) {
    if (week.surprise && id === SURPRISE_ID(week.surprise.id)) act(station);
    else say("That's this week's lunch food: keep it for lunch. Only food that's going off needs you.");
  }

  function pick(id: number) {
    const p = week.surprise;
    if (p && id === SURPRISE_ID(p.id)) {
      say(p.stage === "spoiled" ? `Mouldy ${foodOf(p.foodId).units} can't be eaten. Where do they go?` : `These ${foodOf(p.foodId).units} are getting old, but they're not bad yet. Could the oven turn them into ${foodOf(p.foodId).recipe}?`);
      return;
    }
    const f = KITCHEN_FOODS[id - 1];
    if (f) say(`${cap(unitsOf(week.stock[f.id], f.id))} left for this week. ${PEOPLE} people eat ${f.perDay} a day.`);
  }

  function endDay() {
    const next = nextDay(week);
    if (next === week) return;
    const binned = next.outcomes.slice(week.outcomes.length);
    setWeek(next);
    if (binned.some((o) => o.station === "auto-bin")) setLastOutcome(binned.find((o) => o.station === "auto-bin")!);
    if (next.day >= END_DAY) {
      announce("Friday's done!");
      const left = binned.filter((o) => o.station === "left-over");
      if (left.length) say(`The week is over. Food you ordered too much of goes in the bin: ${left.map((o) => unitsOf(o.units, o.foodId)).join(", ")}.`, "bad");
      const score = next.order ? orderAccuracy(next.order) : 0;
      if (best === null || score > best) writeBest(bestKey, score);
      setTimeout(() => setPhase("end"), left.length ? 3200 : 1700);
      return;
    }
    scene.current?.view("room");
    announce(`${SCHOOL_DAYS[next.day]}`);
    const auto = binned.find((o) => o.station === "auto-bin");
    if (auto) say(outcomeText(auto), "bad");
    requestAnimationFrame(() => mainBtn.current?.focus());
  }

  function showBoard(on: boolean) {
    setBoardView(on);
    scene.current?.view(on ? "board" : "room");
  }

  function toggleFull() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  }

  /* ---------- what to do now ---------- */
  const dayName = SCHOOL_DAYS[Math.min(week.day, END_DAY - 1)];
  const totals = weekTotals(week);
  let hint = "";
  let action = { label: "", run: () => {} };
  if (phase === "play" && !week.served) {
    hint = `${PEOPLE} people are hungry. Serve lunch from the crates.`;
    action = { label: "Serve lunch", run: serve };
  } else if (phase === "play") {
    const p = week.surprise;
    hint = p
      ? `${cap(unitsOf(p.units, p.foodId))} ${p.text.replace(/^\S+ /, "")}. Drag them to the oven, the compost or the bin.`
      : week.day === END_DAY - 1
        ? "Last lunch done! Food left after today goes in the bin."
        : "All sorted. See you tomorrow!";
    action = week.day === END_DAY - 1 ? { label: "Finish the week", run: endDay } : { label: `End ${dayName}`, run: endDay };
  }
  const overlay = phase !== "play";
  const before = phase === "start" || phase === "order";

  return (
    <div className="kz-backdrop fixed inset-0 overflow-hidden text-ink select-none">
      {!noScene && (
        <KitchenScene
          piles={batches}
          locked={overlay || boardView}
          board={board}
          apiRef={scene}
          onFail={() => {
            setNoScene(true);
            setNotesOpen(true);
          }}
          handlers={{ onPick: pick, onDrop: drop, onBoard: () => showBoard(true) }}
        />
      )}

      {/* ---------- the top bar ---------- */}
      <header className="pointer-events-none absolute inset-x-0 top-0 grid grid-cols-[1fr_auto] items-start gap-2 p-3 sm:flex sm:p-4 short:p-2">
        <div className="kz-sticker pointer-events-auto flex w-fit items-center gap-1 rounded-2xl bg-white px-2 py-1.5">
          <span className="font-kids hidden px-1 text-lg leading-none text-lime sm:inline short:hidden">Kitchen Week</span>
          <ol className="flex gap-1" aria-label="Days of the week">
            {SHORT_DAY.map((d, i) => (
              <li
                key={d}
                aria-current={!before && i === week.day ? "step" : undefined}
                className={`rounded-lg px-1.5 py-0.5 text-xs font-bold ${!before && i === week.day ? "bg-[#ffd23b] text-ink" : i < week.day && !before ? "bg-ink/10 text-ink/50 line-through" : "text-ink/60"}`}
              >
                {d}
              </li>
            ))}
          </ol>
        </div>
        {!before && (
          <dl className="kz-sticker pointer-events-auto order-3 col-span-2 flex w-fit gap-3 rounded-2xl bg-white px-3 py-1.5 text-xs tabular-nums sm:order-none sm:text-sm short:text-xs">
            <div className="flex gap-1"><dt className="text-ink-soft">Saved</dt><dd className="font-bold text-basil">{eur(totals.savedEur)}</dd></div>
            <div className="flex gap-1"><dt className="text-ink-soft">Wasted</dt><dd className="font-bold text-tomato">{eur(totals.wastedEur)}</dd></div>
            <div className="flex gap-1"><dt className="whitespace-nowrap text-ink-soft">Went without</dt><dd className="font-bold">{totals.withoutLunch}</dd></div>
          </dl>
        )}
        <div className="pointer-events-auto flex gap-2 sm:ml-auto">
          {!noScene && phase === "play" && !boardView && (
            <button type="button" onClick={() => scene.current?.view("room")} aria-label="Reset the view" title="Reset the view" className="kz-sticker kz-press grid size-11 place-items-center rounded-2xl bg-white text-xl font-bold">
              <span aria-hidden>⟲</span>
            </button>
          )}
          {fullOk && (
            <button type="button" onClick={toggleFull} aria-label={full ? "Leave full screen" : "Full screen"} className="kz-sticker kz-press grid size-11 place-items-center rounded-2xl bg-white text-xl font-bold">
              <span aria-hidden>{full ? "⤡" : "⛶"}</span>
            </button>
          )}
          <button ref={notesBtn} type="button" onClick={() => setNotesOpen((o) => !o)} aria-expanded={notesOpen} aria-controls="kz-notes" className="kz-sticker kz-press flex h-11 min-w-11 items-center justify-center gap-2 rounded-2xl bg-[#ffd23b] px-2.5 font-kids text-lg sm:px-3">
            <span aria-hidden>📋</span> <span className="sr-only sm:not-sr-only">Notes</span>
          </button>
        </div>
      </header>

      {/* ---------- our school's real numbers, a tap away from the chalkboard ---------- */}
      {!overlay && !boardView && (
        <button
          type="button"
          onClick={() => (noScene ? setNotesOpen(true) : showBoard(true))}
          className="kz-sticker kz-press absolute top-[6.4rem] left-3 max-w-[16rem] rounded-2xl bg-[#24453a] px-3 py-1.5 text-left text-white sm:top-20 sm:left-4 sm:max-w-xs sm:py-2 short:hidden"
        >
          <span className="block text-[0.65rem] font-bold tracking-widest text-[#ffe278] uppercase">{school} · real bin</span>
          <span className="block text-xs leading-snug font-semibold sm:text-sm">{board.headline}</span>
        </button>
      )}

      {/* ---------- what just happened ---------- */}
      <div aria-live="polite" className="pointer-events-none absolute inset-x-0 top-[10.6rem] flex justify-center px-4 sm:top-[9.5rem] short:top-14">
        {toast && (
          <p key={toast.id} className={`kz-sticker kz-pop max-w-md rounded-2xl px-4 py-2.5 text-center font-semibold short:py-1.5 short:text-sm ${toast.tone === "good" ? "bg-[#c9f5d9]" : toast.tone === "bad" ? "bg-[#ffd9cf]" : "bg-white"}`}>
            {toast.text}
          </p>
        )}
      </div>
      {banner && (
        <div className="pointer-events-none absolute inset-x-0 top-1/3 flex justify-center" aria-hidden>
          <p key={banner.id} className="kz-sticker kz-banner font-kids rounded-3xl bg-[#ffd23b] px-8 py-4 text-4xl sm:text-6xl">{banner.text}</p>
        </div>
      )}

      {/* ---------- the one thing to do now ---------- */}
      {phase === "play" && !boardView && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 p-3 pb-5 sm:pb-7 short:flex-row short:items-end short:justify-between short:p-2">
          <p className="kz-sticker pointer-events-auto max-w-lg rounded-2xl bg-white px-4 py-2 text-center text-sm font-semibold sm:text-base short:max-w-[58%] short:px-3 short:py-1.5 short:text-left short:text-xs">
            <span className="font-kids text-lime">{dayName} · {week.served ? "after lunch" : "lunchtime"}:</span> {hint}
          </p>
          <button
            ref={mainBtn}
            type="button"
            onClick={action.run}
            className="kz-sticker kz-press pointer-events-auto font-kids rounded-full bg-lime px-10 py-3.5 text-2xl text-white hover:bg-[#2530e6] focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-[#ffd23b] sm:text-3xl short:px-6 short:py-2 short:text-xl"
          >
            {action.label}
          </button>
        </div>
      )}
      {boardView && (
        <div className="absolute inset-x-0 bottom-0 flex justify-center p-5">
          <ul className="sr-only">
            {board.months.map((m) => (
              <li key={m.label}>{m.label}{m.current ? " so far" : ""}: {m.kg} kg in the bin</li>
            ))}
          </ul>
          <button type="button" autoFocus onClick={() => showBoard(false)} className="kz-sticker kz-press font-kids rounded-full bg-white px-8 py-3 text-2xl">
            ← Back to the kitchen
          </button>
        </div>
      )}

      {phase === "start" && <StartCard school={school} board={board} best={best} onStart={start} />}
      {phase === "order" && <OrderSheet order={draft} setOrder={setDraft} onSend={sendOrder} />}
      {phase === "end" && <Results week={week} school={school} board={board} best={best} onAgain={start} />}

      <Notes
        open={notesOpen || noScene}
        pinned={noScene}
        onClose={() => {
          setNotesOpen(false);
          notesBtn.current?.focus();
        }}
        week={week}
        phase={phase}
        onAct={act}
        last={lastOutcome}
        school={school}
        board={board}
        demo={demo}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Card({ children, label, wide = false }: { children: React.ReactNode; label: string; wide?: boolean | "xl" }) {
  return (
    <div className="absolute inset-0 grid place-items-center overflow-y-auto bg-ink/35 p-3 sm:p-6">
      <section role="dialog" aria-modal="true" aria-label={label} className={`kz-sticker kz-pop w-full min-w-0 rounded-3xl bg-[#fffaf0] p-5 sm:p-7 ${wide === "xl" ? "max-w-5xl" : wide ? "max-w-3xl" : "max-w-lg"}`}>
        {children}
      </section>
    </div>
  );
}

function ChalkBars({ board, small = false }: { board: BoardData; small?: boolean }) {
  const max = Math.max(1, ...board.months.map((m) => m.kg));
  return (
    <ol className={`grid grid-flow-col items-end gap-2 ${small ? "h-24" : "h-32"}`} aria-label="Food in our school's bin each month">
      {board.months.map((m) => (
        <li key={m.label} className="flex h-full flex-col items-center justify-end gap-1 text-white">
          <span className="text-xs font-bold tabular-nums">{m.kg.toLocaleString("en-GB")} kg</span>
          <span className={`w-full rounded-t-md ${m.current ? "bg-[#ffe278]/55" : "bg-[#ffe278]"}`} style={{ height: `${Math.max(6, (m.kg / max) * 70)}%` }} />
          <span className="text-xs">{m.label}{m.current ? " so far" : ""}</span>
        </li>
      ))}
    </ol>
  );
}

function StartCard({ school, board, best, onStart }: { school: string; board: BoardData; best: number | null; onStart: () => void }) {
  return (
    <Card label="Kitchen Week">
      <p className="text-xs font-bold tracking-[0.2em] text-ink-soft uppercase">{school}</p>
      <h1 className="font-kids mt-1 text-5xl text-lime sm:text-6xl">Kitchen Week</h1>
      <p className="mt-2 text-lg">This week you run the school kitchen. Feed {STUDENTS} students and {TEACHERS} teachers, and waste nothing.</p>
      <ol className="mt-4 space-y-2 text-[0.95rem]">
        <li className="flex gap-3"><span aria-hidden className="text-2xl">📊</span><span><b>1. Look back.</b> See what the kitchen ordered in past months, and how much went in the bin.</span></li>
        <li className="flex gap-3"><span aria-hidden className="text-2xl">📝</span><span><b>2. Order.</b> Too little and someone gets no lunch. Too much and it ends in the bin.</span></li>
        <li className="flex gap-3"><span aria-hidden className="text-2xl">🍌</span><span><b>3. Rescue.</b> Every day some food starts to go off. Oven, compost or bin? You decide.</span></li>
      </ol>
      <div className="mt-4 rounded-2xl bg-[#24453a] p-3 text-white">
        <p className="text-xs font-bold tracking-widest text-[#ffe278] uppercase">Our real kitchen bin</p>
        <p className="font-semibold">{board.headline}</p>
      </div>
      <button type="button" autoFocus onClick={onStart} className="kz-sticker kz-press font-kids mt-5 w-full rounded-full bg-lime py-4 text-3xl text-white hover:bg-[#2530e6] focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-[#ffd23b]">
        Start the week
      </button>
      {best !== null && <p className="mt-2 text-center text-sm text-ink-soft">Your best order: {best}% exact</p>}
      <p className="mt-2 hidden text-center text-sm font-semibold text-lime portrait:max-sm:block">Tip: turn your phone sideways for a bigger kitchen.</p>
    </Card>
  );
}

/* ---------- the order sheet ---------- */
const STEP = 10;
const clampOrder = (v: number) => Math.max(0, Math.min(2000, Math.round(v)));

/** A number box a child can clear and retype: the text is theirs until they leave the box. */
function OrderInput({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  const [shown, setShown] = useState(value);
  if (value !== shown) {
    // changed by the + and − buttons
    setShown(value);
    setText(String(value));
  }
  return (
    <input
      type="number"
      inputMode="numeric"
      min={0}
      max={2000}
      step={STEP}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const v = Number(e.target.value);
        if (e.target.value.trim() !== "" && Number.isFinite(v)) {
          setShown(clampOrder(v));
          onChange(clampOrder(v));
        }
      }}
      onBlur={() => setText(String(value))}
      aria-label={label}
      className="w-20 rounded-xl border-2 border-ink bg-white py-1.5 text-center text-lg font-bold tabular-nums"
    />
  );
}

function OrderStepper({ id, value, setOrder }: { id: KitchenFoodId; value: number; setOrder: (fn: (o: Counts) => Counts) => void }) {
  const f = foodOf(id);
  const bump = (d: number) => setOrder((o) => ({ ...o, [id]: clampOrder(o[id] + d) }));
  return (
    <span className="flex items-center justify-center gap-1">
      <button type="button" onClick={() => bump(-STEP)} aria-label={`${STEP} fewer ${f.units}`} className="kz-press h-9 rounded-full border-2 border-ink bg-white px-2 text-sm font-bold">−10</button>
      <OrderInput label={`${f.name} to order`} value={value} onChange={(v) => setOrder((o) => ({ ...o, [id]: v }))} />
      <button type="button" onClick={() => bump(STEP)} aria-label={`${STEP} more ${f.units}`} className="kz-press h-9 rounded-full border-2 border-ink bg-white px-2 text-sm font-bold">+10</button>
    </span>
  );
}

/** One food's past months: ordered, eaten and thrown away, as a bar and in words. */
function PastFood({ id, value, setOrder }: { id: KitchenFoodId; value: number; setOrder: (fn: (o: Counts) => Counts) => void }) {
  const f = foodOf(id);
  const weeks = PAST_WEEKS.map((w) => w.find((x) => x.foodId === id)!);
  const scale = Math.max(...weeks.map((w) => Math.max(w.ordered, w.wanted)));
  const pct = (n: number) => `${(n / scale) * 100}%`;
  return (
    <li className="rounded-2xl border-2 border-ink/15 bg-white p-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <FoodIcon name={f.name} size={32} />
        <span className="font-kids text-xl">{f.name}</span>
        <span className="text-xs text-ink-soft">({f.who})</span>
      </div>
      <ol className="mt-2 space-y-2">
        {weeks.map((w, i) => (
          <li key={i} className="grid grid-cols-[4.6rem_1fr] items-center gap-2 text-sm">
            <span className="text-xs font-semibold text-ink-soft">{PAST_MONTHS[i]}</span>
            <div>
              <div className="flex h-4 w-full overflow-hidden rounded-md bg-ink/5" aria-hidden>
                <span className="h-full bg-[#13a05a]" style={{ width: pct(w.eaten) }} />
                {w.binned > 0 && <span className="h-full bg-[#e2402a]" style={{ width: pct(w.binned) }} />}
                {w.ranOut > 0 && <span className="kz-hatch h-full rounded-r-md border-2 border-dashed border-[#e2402a]" style={{ width: pct(w.ranOut) }} />}
              </div>
              <p className="mt-0.5 text-xs leading-tight">
                Ordered <b>{w.ordered}</b> · <b className="text-[#0d7a43]">{w.eaten} eaten</b>
                {w.binned > 0 && <> · <b className="text-tomato">{w.binned} in the bin</b></>}
                {w.ranOut > 0 && <> · <b className="text-tomato">ran out: {w.ranOut} people got none</b></>}
              </p>
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-2 flex items-center justify-between gap-2 border-t-2 border-ink/10 pt-2">
        <span className="font-semibold">You order</span>
        <OrderStepper id={id} value={value} setOrder={setOrder} />
      </div>
    </li>
  );
}

function OrderSheet({ order, setOrder, onSend }: { order: Counts; setOrder: (fn: (o: Counts) => Counts) => void; onSend: () => void }) {
  const [hint, setHint] = useState(false);
  const missing = KITCHEN_FOODS.filter((f) => !order[f.id]);
  return (
    <Card label="This week's order" wide="xl">
      <p className="text-xs font-bold tracking-[0.2em] text-ink-soft uppercase">Sunday night · the order sheet</p>
      <h2 className="font-kids text-4xl text-lime">How much food will you order?</h2>
      <p className="mt-1">
        It arrives on Monday and has to last <b>Monday to Friday</b>. Here is a normal week in each of the last three months: what the kitchen
        ordered, what was eaten, and what went in the bin.
      </p>
      <p className="mt-2 inline-flex flex-wrap items-center gap-2 rounded-2xl bg-[#ffd23b] px-3 py-1.5 font-semibold">
        <span aria-hidden>🧑‍🎓</span> This week: {STUDENTS} students + {TEACHERS} teachers = {PEOPLE} people, the same as in those months.
      </p>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold" aria-hidden>
        <span className="flex items-center gap-1.5"><span className="inline-block h-3 w-5 rounded-sm bg-[#13a05a]" />eaten</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-3 w-5 rounded-sm bg-[#e2402a]" />in the bin</span>
        <span className="flex items-center gap-1.5"><span className="kz-hatch inline-block h-3 w-5 rounded-sm border-2 border-dashed border-[#e2402a]" />ran out: people got none</span>
      </p>
      <ul className="mt-3 grid gap-3 lg:grid-cols-2">
        {KITCHEN_FOODS.map((f) => (
          <PastFood key={f.id} id={f.id} value={order[f.id]} setOrder={setOrder} />
        ))}
      </ul>
      <div className="mt-3 text-sm">
        {hint ? (
          <p className="rounded-2xl bg-[#fff4c2] p-2.5">
            <b>Hint:</b> what people really want is what they ate, plus anyone who got none. Some months a bit more, some a bit less: the middle is
            your best guess. The red part is what you don&apos;t need to order.
          </p>
        ) : (
          <button type="button" onClick={() => setHint(true)} className="kz-press rounded-full border-2 border-ink bg-white px-3 py-1 font-semibold">💡 Need a hint?</button>
        )}
      </div>
      <button
        type="button"
        onClick={onSend}
        disabled={missing.length > 0}
        className="kz-sticker kz-press font-kids mt-4 w-full rounded-full bg-lime py-3 text-2xl text-white disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-[#ffd23b]"
      >
        Send the order
      </button>
      {missing.length > 0 && (
        <p className="mt-2 text-center text-sm text-ink-soft" aria-live="polite">
          Still to fill in: {missing.map((f) => f.name.toLowerCase()).join(", ")}.
        </p>
      )}
    </Card>
  );
}

/* ---------- Friday ---------- */
function Results({ week, school, board, best, onAgain }: { week: Week; school: string; board: BoardData; best: number | null; onAgain: () => void }) {
  const t = weekTotals(week);
  const accuracy = week.order ? orderAccuracy(week.order) : 0;
  const stars = [
    { ok: accuracy >= 90, text: `Order ${accuracy}% exact` },
    { ok: t.surprises > 0 && t.rescues === t.surprises, text: `Food rescued: ${t.rescues} of ${t.surprises}` },
    { ok: t.withoutLunch === 0, text: t.withoutLunch ? `${t.withoutLunch} lunches went without` : "Nobody went without" },
  ];
  const won = stars.filter((s) => s.ok).length;
  const exact = exactOrder();
  const wastedBy = new Map<KitchenFoodId, number>();
  for (const o of week.outcomes) if (o.result === "wasted") wastedBy.set(o.foodId, (wastedBy.get(o.foodId) ?? 0) + o.eur);
  const tipsFor = [...wastedBy.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  const tips = [...tipsFor, ...KITCHEN_FOODS.map((f) => f.id)].filter((id, i, a) => a.indexOf(id) === i).slice(0, 2).map(fact);
  return (
    <Card label="Your week in the kitchen" wide>
      <h2 className="font-kids text-4xl text-lime sm:text-5xl">{won === 3 ? "A zero-waste week!" : won === 2 ? "Nearly zero waste" : "Your week in the kitchen"}</h2>
      <p className="kz-wiggle mt-2 text-4xl" aria-label={`${won} of 3 stars`}>
        {[0, 1, 2].map((i) => (
          <span key={i} aria-hidden className={i < won ? "" : "opacity-25 grayscale"}>⭐</span>
        ))}
      </p>
      <ul className="mt-2 grid gap-2 sm:grid-cols-3">
        {stars.map((s) => (
          <li key={s.text} className={`rounded-2xl border-2 border-ink p-3 font-semibold ${s.ok ? "bg-[#c9f5d9]" : "bg-[#ffe3db]"}`}>
            <span aria-hidden>{s.ok ? "✓ " : "✗ "}</span>
            {s.text}
          </li>
        ))}
      </ul>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-2xl bg-white p-2"><dt className="text-xs text-ink-soft">Saved by cooking</dt><dd className="font-kids text-2xl text-basil">{eur(t.savedEur)}</dd></div>
        <div className="rounded-2xl bg-white p-2"><dt className="text-xs text-ink-soft">Composted</dt><dd className="font-kids text-2xl">{eur(t.compostedEur)}</dd></div>
        <div className="rounded-2xl bg-white p-2"><dt className="text-xs text-ink-soft">Wasted</dt><dd className="font-kids text-2xl text-tomato">{eur(t.wastedEur)}</dd></div>
      </dl>
      {week.order && (
        <div className="mt-3 rounded-2xl bg-white p-3">
          <p className="font-semibold">Your order, and the exact amount Kitchen Zero orders for {PEOPLE} people:</p>
          <ul className="mt-1 space-y-1 text-sm">
            {KITCHEN_FOODS.map((f) => {
              const mine = week.order![f.id];
              const diff = mine - exact[f.id];
              return (
                <li key={f.id} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1"><FoodIcon name={f.name} size={20} />{f.name}</span>
                  <span className="text-right tabular-nums">
                    <span className={diff === 0 ? "text-basil" : "text-tomato"}>{mine}</span> · <b>{exact[f.id]}</b>
                    <span className="ml-2 text-xs text-ink-soft">{diff === 0 ? "exact!" : diff > 0 ? `${diff} too many` : `${-diff} too few`}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <div className="mt-3 rounded-2xl bg-[#24453a] p-4 text-white">
        <p className="text-xs font-bold tracking-widest text-[#ffe278] uppercase">And in real life · {school}</p>
        <p className="mb-2 font-semibold">{board.headline}</p>
        <ChalkBars board={board} small />
      </div>
      <ul className="mt-3 space-y-2">
        {tips.map((f) => (
          <li key={f.id} className="flex items-center gap-3 rounded-2xl bg-white p-2.5 text-sm">
            <FoodIcon name={f.name} size={32} />
            <span><b>Try at home:</b> {f.tip}</span>
          </li>
        ))}
      </ul>
      <button type="button" autoFocus onClick={onAgain} className="kz-sticker kz-press font-kids mt-4 w-full rounded-full bg-lime py-4 text-3xl text-white focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-[#ffd23b]">
        Play another week
      </button>
      {best !== null && <p className="mt-2 text-center text-sm text-ink-soft">Your best order: {best}% exact</p>}
    </Card>
  );
}

/* ---------- the notes: everything in words, and every move as a button ---------- */
function Notes({
  open,
  pinned,
  onClose,
  week,
  phase,
  onAct,
  last,
  school,
  board,
  demo,
}: {
  open: boolean;
  pinned: boolean;
  onClose: () => void;
  week: Week;
  phase: Phase;
  onAct: (s: Station) => void;
  last: Outcome | null;
  school: string;
  board: BoardData;
  demo: boolean;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (open && !pinned) title.current?.focus();
  }, [open, pinned]);
  useEffect(() => {
    if (!open || pinned) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, pinned, onClose]);
  if (!open) return null;
  const f = last ? fact(last.foodId) : null;
  const p = week.surprise;
  return (
    <aside
      id="kz-notes"
      aria-labelledby="kz-notes-title"
      className={`kz-sticker absolute z-20 flex flex-col overflow-hidden bg-[#fffaf0] select-text ${pinned ? "inset-x-3 top-20 bottom-3 rounded-3xl sm:inset-x-auto sm:right-4 sm:w-[26rem]" : "inset-x-0 bottom-0 max-h-[75dvh] rounded-t-3xl sm:inset-x-auto sm:top-20 sm:right-4 sm:bottom-4 sm:max-h-none sm:w-[26rem] sm:rounded-3xl"}`}
    >
      <div className="flex items-center justify-between gap-2 border-b-2 border-ink/10 px-4 py-3">
        <h2 id="kz-notes-title" ref={title} tabIndex={-1} className="font-kids text-2xl outline-none">
          {pinned ? "Kitchen Week" : "Notes"}
        </h2>
        {!pinned && (
          <button type="button" onClick={onClose} aria-label="Close the notes" className="kz-press grid size-9 place-items-center rounded-full border-2 border-ink bg-white text-lg font-bold">
            ✕
          </button>
        )}
      </div>
      <div className="space-y-4 overflow-y-auto p-4">
        {pinned && <p className="rounded-2xl bg-white p-3 text-sm">The 3D kitchen can&apos;t open on this device. You can play the whole week from here.</p>}

        {phase === "play" && (
          <section aria-label="In the kitchen">
            <h3 className="font-kids text-lg">In the kitchen · {SCHOOL_DAYS[Math.min(week.day, END_DAY - 1)]}</h3>
            {p && (
              <div className="mt-2 rounded-2xl border-2 border-ink bg-[#fff4c2] p-2">
                <div className="flex items-center gap-2">
                  <FoodIcon name={foodOf(p.foodId).name} size={32} />
                  <span className="min-w-0 flex-1 text-sm">
                    <b>{unitsOf(p.units, p.foodId)}</b> {p.text.replace(/^\S+ /, "")}
                  </span>
                </div>
                <span className="mt-2 flex gap-1.5">
                  {STATIONS.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onAct(s.id)}
                      aria-label={`${s.label}: the ${unitsOf(p.units, p.foodId)}${s.id === "cook" ? ` (${foodOf(p.foodId).recipe})` : ""}`}
                      className="kz-press flex-1 rounded-full bg-white py-1.5 text-sm font-bold ring-2 ring-ink hover:bg-row focus-visible:outline-4 focus-visible:outline-scan"
                    >
                      <span aria-hidden>{s.icon}</span> {s.label}
                    </button>
                  ))}
                </span>
              </div>
            )}
            <ul className="mt-2 grid grid-cols-2 gap-1.5 text-sm">
              {KITCHEN_FOODS.map((food) => (
                <li key={food.id} className="flex items-center gap-1.5 rounded-xl bg-white px-2 py-1">
                  <FoodIcon name={food.name} size={20} />
                  <span>{unitsOf(week.stock[food.id], food.id)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-ink-soft">{PEOPLE} people eat this much at each lunch: {KITCHEN_FOODS.map((x) => `${x.perDay} ${x.units}`).join(", ")}.</p>
          </section>
        )}

        {last && f && (
          <section aria-label="Did you know?" className="rounded-2xl bg-white p-3">
            <h3 className="font-kids text-lg">Did you know?</h3>
            <p className="mt-1 text-sm font-semibold">{outcomeText(last)}</p>
            <p className="mt-1 text-sm">
              {f.fact}
              {f.source && (
                <>
                  {" "}
                  <a href={f.source.url} target="_blank" rel="noreferrer" className="text-ink-soft underline">Source: {f.source.name}</a>
                </>
              )}
            </p>
            <p className="mt-1 text-sm text-basil">Tip: {f.tip}</p>
          </section>
        )}

        <section aria-label="How to play">
          <h3 className="font-kids text-lg">How to play</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
            <li>Sunday: look at past months and order the week&apos;s food for {STUDENTS} students and {TEACHERS} teachers.</li>
            <li>Every day: serve lunch. Then some food starts to go off.</li>
            <li><b className="text-[#e08a00]">Getting old</b> (brown, hard, bendy): drag it to the <b>oven</b>. It becomes banana bread, croutons or soup, and it&apos;s still lunch.</li>
            <li><b className="text-[#e2402a]">Mouldy or rotten</b>: nobody can eat it. Drag it to the <b>compost</b> for the school garden.</li>
            <li>The bin is always waste. Food nobody rescues goes in the bin at night.</li>
            <li>After Friday, food you ordered too much of goes in the bin.</li>
            <li>Drag the room to look around. Tap the chalkboard to see our school&apos;s bin.</li>
          </ul>
        </section>

        <section aria-label="Our school's bin" className="rounded-2xl bg-[#24453a] p-3 text-white">
          <h3 className="text-xs font-bold tracking-widest text-[#ffe278] uppercase">{school} · our real kitchen bin</h3>
          <p className="mt-1 mb-2 font-semibold">{board.headline}</p>
          <ChalkBars board={board} small />
          <p className="mt-2 text-xs text-white/75">Kitchen Zero&apos;s camera over the school kitchen bin counts every throw.{demo ? " This is a demo school: its numbers are simulated and reset every morning." : ""}</p>
        </section>
        <p className="text-xs text-ink-soft">Nothing you do in this game is saved or sent anywhere.</p>
      </div>
    </aside>
  );
}

