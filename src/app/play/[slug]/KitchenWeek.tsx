"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { FoodIcon } from "@/components/FoodIcon";
import { KIDS_FOODS, type KidsFood } from "@/domain/kidsFacts";
import {
  choicesNeeded,
  DELIVERY_DAY,
  END_DAY,
  foodOf,
  handle,
  KITCHEN_FOODS,
  newWeek,
  nextDay,
  ORDER_DAY,
  orderAccuracy,
  orderMonday,
  PAST_WEEKS,
  placeOrder,
  SCHOOL_DAYS,
  serveLunch,
  stageOf,
  weekAccuracy,
  weekTotals,
  type Counts,
  type KitchenFoodId,
  type KitchenWeek as Week,
  type Outcome,
  type Pile,
  type Station,
} from "@/domain/kitchenWeek";
import { KitchenScene, type SceneApi, type SceneBatch } from "./KitchenScene";
import type { BoardData } from "./kitchenRoom";

const FACTS = new Map(KIDS_FOODS.map((f) => [f.id, f]));
const fact = (id: KitchenFoodId) => FACTS.get(id) as KidsFood;
const eur = (n: number) => `€${n.toFixed(2)}`;
const STAGE_TEXT = { fresh: "fresh", old: "getting old", spoiled: "spoiled" } as const;
const STAGE_CLASS = { fresh: "bg-[#13a05a]", old: "bg-[#e08a00]", spoiled: "bg-[#e2402a]" } as const;
const SHORT_DAY = ["Mon", "Tue", "Wed", "Thu", "Fri"];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const ONE: Record<KitchenFoodId, string> = { banana: "banana", bread: "loaf", apple: "apple", milk: "carton", carrot: "carrot", tomato: "tomato" };
const unitsOf = (n: number, id: KitchenFoodId) => `${n} ${n === 1 ? ONE[id] : foodOf(id).units}`;

const STATIONS: { id: Station; label: string; icon: string }[] = [
  { id: "cook", label: "Cook", icon: "🍳" },
  { id: "compost", label: "Compost", icon: "🌱" },
  { id: "bin", label: "Bin", icon: "🗑️" },
];

function outcomeText(o: Outcome): string {
  const f = foodOf(o.foodId);
  const n = unitsOf(o.units, o.foodId);
  switch (o.result) {
    case "saved":
      return `${cap(f.recipe)}! ${n} saved (${eur(o.eur)}).`;
    case "good-compost":
      return `${cap(n)} composted for the school garden. Right place for spoiled food.`;
    case "too-late":
      return `Too late to cook: these ${f.units} are spoiled. Compost them.`;
    default:
      if (o.station === "compost") return `${cap(n)} composted, but they were still good: ${eur(o.eur)} wasted. Cook food before it spoils.`;
      return o.stage === "spoiled" ? `${cap(n)} in the bin: ${eur(o.eur)} wasted. Spoiled food goes to the compost.` : `${cap(n)} in the bin, and they were still good: ${eur(o.eur)} wasted.`;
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
/* ---------- full screen ---------- */
function subscribeFull(cb: () => void) {
  document.addEventListener("fullscreenchange", cb);
  return () => document.removeEventListener("fullscreenchange", cb);
}
const isFull = () => !!document.fullscreenElement;
const canFull = () => !!document.fullscreenEnabled;

type Phase = "start" | "monday" | "play" | "order" | "end";
const ZERO = () => Object.fromEntries(KITCHEN_FOODS.map((f) => [f.id, 0])) as Counts;
type Toast = { id: number; text: string; tone: "good" | "bad" | "info" };

export function KitchenWeek({ slug, school, board, demo }: { slug: string; school: string; board: BoardData; demo: boolean }) {
  const [phase, setPhase] = useState<Phase>("start");
  const [week, setWeek] = useState<Week>(newWeek);
  const [picks, setPicks] = useState<Partial<Record<KitchenFoodId, number>>>({});
  const [mondayDraft, setMondayDraft] = useState<Counts>(ZERO);
  const [order, setOrder] = useState<Counts>(ZERO);
  const [notesOpen, setNotesOpen] = useState(false);
  const [noScene, setNoScene] = useState(false);
  const [boardView, setBoardView] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [banner, setBanner] = useState<{ id: number; text: string } | null>(null);
  const [lastOutcome, setLastOutcome] = useState<Outcome | null>(null);
  const scene = useRef<SceneApi | null>(null);
  const notesBtn = useRef<HTMLButtonElement>(null);
  const mainBtn = useRef<HTMLButtonElement>(null);
  const bestKey = `kz-kitchen-best-v3-${slug}`;
  const best = useSyncExternalStore(subscribeBest, () => readBest(bestKey), () => null);
  const full = useSyncExternalStore(subscribeFull, isFull, () => false);
  const fullOk = useSyncExternalStore(subscribeFull, canFull, () => false);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast((x) => (x?.id === toast.id ? null : x)), 4200);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner((x) => (x?.id === banner.id ? null : x)), 1900);
    return () => clearTimeout(t);
  }, [banner]);
  const say = (text: string, tone: Toast["tone"] = "info") => setToast({ id: Date.now() + Math.random(), text, tone });
  const announce = (text: string) => setBanner({ id: Date.now(), text });

  /* ---------- what the scene draws ---------- */
  const choices = useMemo(() => (phase === "play" ? choicesNeeded(week) : []), [week, phase]);
  const firstOf = (id: KitchenFoodId): number | undefined => {
    const good = week.piles.filter((p) => p.foodId === id && stageOf(foodOf(id), p.age) !== "spoiled");
    const picked = picks[id];
    if (picked !== undefined && good.some((p) => p.id === picked)) return picked;
    return good.reduce<Pile | undefined>((a, p) => (!a || p.age > a.age ? p : a), undefined)?.id;
  };
  const batches: SceneBatch[] = useMemo(
    () =>
      (phase === "start" ? [] : week.piles).map((p) => ({
        id: p.id,
        foodId: p.foodId,
        units: p.units,
        stage: stageOf(foodOf(p.foodId), p.age),
        batch: p.batch,
        first: choices.includes(p.foodId) && firstOf(p.foodId) === p.id,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- firstOf reads week and picks, both listed
    [week, picks, choices, phase],
  );

  /* ---------- actions ---------- */
  function start() {
    setWeek(newWeek());
    setPicks({});
    setMondayDraft(ZERO());
    setOrder(ZERO());
    setLastOutcome(null);
    setPhase("monday");
  }

  function sendMonday() {
    const next = orderMonday(week, mondayDraft);
    if (next === week) return;
    setWeek(next);
    setOrder({ ...next.mondayOrder! });
    setPhase("play");
    scene.current?.view("room");
    announce("Monday morning");
    say("Your order is here! Look at the crates, then serve lunch.");
    requestAnimationFrame(() => mainBtn.current?.focus());
  }

  function act(id: number, station: Station) {
    const next = handle(week, id, station);
    if (next === week) return;
    const o = next.outcomes.at(-1)!;
    if (!next.piles.some((p) => p.id === id)) scene.current?.expect(id, station);
    setWeek(next);
    setLastOutcome(o);
    say(outcomeText(o), o.result === "saved" || o.result === "good-compost" ? "good" : o.result === "too-late" ? "info" : "bad");
    if (!week.served && o.stage !== "spoiled" && o.result !== "too-late")
      setTimeout(() => say(`Careful: that was today's lunch. Some children may go without ${foodOf(o.foodId).name.toLowerCase()}.`, "bad"), 2600);
  }

  function pick(id: number) {
    const p = week.piles.find((x) => x.id === id);
    if (!p) return;
    if (!week.served && choices.includes(p.foodId)) {
      setPicks((x) => ({ ...x, [p.foodId]: id }));
      say(`Lunch will use the ${p.batch === 0 ? "Monday" : "Wednesday"} ${foodOf(p.foodId).units} first.`);
      return;
    }
    const stage = stageOf(foodOf(p.foodId), p.age);
    if (!week.served) say("This is for today's lunch. Press Serve lunch when you're ready.");
    else if (stage === "spoiled") say(`These ${foodOf(p.foodId).units} are spoiled. Drag them to the compost.`);
    else if (stage === "old") say(`Getting old: drag them to the oven for ${foodOf(p.foodId).recipe}.`);
    else say(`Still fresh. Leave them for tomorrow's lunch.`);
  }

  function serve() {
    const next = serveLunch(week, picks);
    if (next === week) return;
    const eaten: Partial<Record<KitchenFoodId, number>> = {};
    let fed = 0;
    const short: string[] = [];
    for (const f of KITCHEN_FOODS) {
      eaten[f.id] = next.eaten[f.id] - week.eaten[f.id];
      fed += eaten[f.id]!;
      const s = next.ranOut[f.id] - week.ranOut[f.id];
      if (s > 0) short.push(`${s} wanted ${f.name.toLowerCase()}`);
    }
    scene.current?.lunch(eaten);
    setWeek(next);
    if (short.length) say(`Lunch served: ${fed} portions. But ${short.join(", ")} and there were none left.`, "bad");
    else say(`Lunch served: ${fed} portions, and nobody went without!`, "good");
  }

  function endDay() {
    if (week.day === ORDER_DAY && !week.order) {
      setPhase("order");
      return;
    }
    goToNextDay(week);
  }
  function goToNextDay(from: Week) {
    const next = nextDay(from);
    if (next === from) return;
    const binned = next.outcomes.slice(from.outcomes.length).filter((o) => o.station === "auto-bin");
    setWeek(next);
    setPicks({});
    if (next.day >= END_DAY) {
      announce("Friday!");
      const score = weekAccuracy(next);
      if (best === null || score > best) writeBest(bestKey, score);
      setTimeout(() => setPhase("end"), 1700);
      return;
    }
    setPhase("play");
    scene.current?.view("room");
    announce(next.day === DELIVERY_DAY ? "Wednesday: delivery!" : `${SCHOOL_DAYS[next.day]} morning`);
    if (binned.length)
      say(`Overnight, spoiled food went in the bin: ${binned.map((o) => unitsOf(o.units, o.foodId)).join(", ")} (${eur(binned.reduce((n, o) => n + o.eur, 0))} wasted).`, "bad");
    else if (next.day === DELIVERY_DAY) say("Your order arrived. Two batches now: choose which one lunch uses first.");
    requestAnimationFrame(() => mainBtn.current?.focus());
  }
  function sendOrder() {
    const placed = placeOrder(week, order);
    if (placed === week) return;
    goToNextDay(placed);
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
  const dayName = SCHOOL_DAYS[Math.min(week.day, SCHOOL_DAYS.length - 1)];
  const totals = weekTotals(week);
  const anySpoiled = week.piles.some((p) => stageOf(foodOf(p.foodId), p.age) === "spoiled");
  let hint = "";
  let action = { label: "", run: () => {} };
  if (phase === "play" && !week.served) {
    hint = choices.length
      ? `Two batches of ${choices.map((id) => foodOf(id).name.toLowerCase()).join(" and ")}. Tap the batch lunch should use first.`
      : "Check the crates, then serve lunch to the dining hall.";
    action = { label: "Serve lunch", run: serve };
  } else if (phase === "play") {
    hint =
      week.day === END_DAY - 1
        ? "Last day! What's left after today is wasted. Cook what you can."
        : anySpoiled
          ? "Leftovers: spoiled → compost, getting old → oven. Fresh food can wait for tomorrow."
          : "Leftovers: getting old → oven. Fresh food can wait for tomorrow.";
    action =
      week.day === ORDER_DAY
        ? { label: "Write Wednesday's order", run: endDay }
        : week.day === END_DAY - 1
          ? { label: "Finish the week", run: endDay }
          : { label: `End ${dayName}`, run: endDay };
  }

  const overlay = phase !== "play";
  const before = phase === "start" || phase === "monday";

  return (
    <div className="kz-backdrop fixed inset-0 overflow-hidden text-ink select-none">
      {!noScene && (
        <KitchenScene
          piles={batches}
          locked={overlay || boardView || phase !== "play"}
          board={board}
          apiRef={scene}
          onFail={() => {
            setNoScene(true);
            setNotesOpen(true);
          }}
          handlers={{ onPick: pick, onDrop: act, onBoard: () => showBoard(true) }}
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
            <span className="font-kids text-lime">{dayName} · {week.served ? "after lunch" : "morning"}:</span> {hint}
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
      {phase === "monday" && <MondayOrder order={mondayDraft} setOrder={setMondayDraft} onSend={sendMonday} />}
      {phase === "order" && <OrderBoard week={week} order={order} setOrder={setOrder} onSend={sendOrder} onClose={() => setPhase("play")} />}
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
        choices={choices}
        firstOf={firstOf}
        onPick={pick}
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
      <p className="mt-2 text-lg">You run the school kitchen from Monday to Thursday. Feed every child, and waste nothing.</p>
      <ul className="mt-4 space-y-2 text-[0.95rem]">
        <li className="flex gap-3"><span aria-hidden className="text-2xl">🔮</span><span><b>First</b> look at the last four weeks and predict how much food to order for Monday and Tuesday.</span></li>
        <li className="flex gap-3"><span aria-hidden className="text-2xl">🍽️</span><span><b>Every morning</b> pick which batch lunch uses first. Old food first, or it spoils.</span></li>
        <li className="flex gap-3"><span aria-hidden className="text-2xl">🍳</span><span><b>After lunch</b> drag leftovers to the oven, the compost or the bin. Or keep them for tomorrow.</span></li>
        <li className="flex gap-3"><span aria-hidden className="text-2xl">📝</span><span><b>On Tuesday</b> order again, for Wednesday and Thursday. Too little and children go hungry. Too much ends in the bin.</span></li>
      </ul>
      <div className="mt-4 rounded-2xl bg-[#24453a] p-3 text-white">
        <p className="text-xs font-bold tracking-widest text-[#ffe278] uppercase">Our real kitchen bin</p>
        <p className="font-semibold">{board.headline}</p>
      </div>
      <button type="button" autoFocus onClick={onStart} className="kz-sticker kz-press font-kids mt-5 w-full rounded-full bg-lime py-4 text-3xl text-white hover:bg-[#2530e6] focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-[#ffd23b]">
        Start the week
      </button>
      {best !== null && <p className="mt-2 text-center text-sm text-ink-soft">Your best orders: {best}% exact</p>}
      <p className="mt-2 hidden text-center text-sm font-semibold text-lime portrait:max-sm:block">Tip: turn your phone sideways for a bigger kitchen.</p>
    </Card>
  );
}

/* ---------- Tuesday: Wednesday's order ---------- */
const clampOrder = (v: number) => Math.max(0, Math.min(200, Math.round(v)));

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
      max={200}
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
      className="w-16 rounded-xl border-2 border-ink bg-white py-1.5 text-center text-lg font-bold tabular-nums"
    />
  );
}

/** On the counter now, and the last day each batch is still good to eat. */
function counterNote(week: Week, id: KitchenFoodId): string {
  const f = foodOf(id);
  const mine = week.piles.filter((p) => p.foodId === id);
  if (!mine.length) return "none left";
  return mine
    .map((p) => {
      let last = week.day;
      while (last + 1 < END_DAY && stageOf(f, p.age + (last + 1 - week.day)) !== "spoiled") last++;
      const ok = stageOf(f, p.age) !== "spoiled";
      return ok ? `${p.units}, good until ${SCHOOL_DAYS[last]}` : `${p.units}, spoiled`;
    })
    .join(" · ");
}

function OrderBoard({
  week,
  order,
  setOrder,
  onSend,
  onClose,
}: {
  week: Week;
  order: Counts;
  setOrder: (fn: (o: Counts) => Counts) => void;
  onSend: () => void;
  onClose: () => void;
}) {
  const bump = (id: KitchenFoodId, d: number) => setOrder((o) => ({ ...o, [id]: clampOrder(o[id] + d) }));
  return (
    <Card label="Wednesday's order" wide>
      <h2 className="font-kids text-4xl text-lime">Wednesday&apos;s order</h2>
      <p className="mt-1">
        It arrives tomorrow morning and has to last <b>Wednesday and Thursday</b>. Count what&apos;s still good on the counter, and order the rest.
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[34rem] text-sm">
          <thead>
            <tr className="text-left text-ink-soft">
              <th className="py-1 font-semibold">Food</th>
              <th className="py-1 text-right font-semibold">Eaten a day</th>
              <th className="py-1 pl-4 font-semibold">On the counter</th>
              <th className="py-1 text-right font-semibold">You ordered Monday</th>
              <th className="py-1 text-center font-semibold">Order now</th>
            </tr>
          </thead>
          <tbody>
            {KITCHEN_FOODS.map((f) => (
              <tr key={f.id} className="border-t-2 border-ink/10">
                <td className="py-2">
                  <span className="flex items-center gap-2 font-semibold">
                    <FoodIcon name={f.name} size={32} />
                    <span>
                      {f.name}
                      {week.ranOut[f.id] > 0 && <span className="block text-xs font-normal text-tomato">ran out: {week.ranOut[f.id]} went without</span>}
                    </span>
                  </span>
                </td>
                <td className="py-2 text-right text-base font-bold tabular-nums">{f.perDay}</td>
                <td className="py-2 pl-4 text-ink-soft">{counterNote(week, f.id)}</td>
                <td className="py-2 text-right tabular-nums text-ink-soft">{week.mondayOrder?.[f.id] ?? 0}</td>
                <td className="py-2">
                  <span className="flex items-center justify-center gap-1">
                    <button type="button" onClick={() => bump(f.id, -1)} aria-label={`One fewer ${f.units}`} className="kz-press size-9 rounded-full border-2 border-ink bg-white text-lg font-bold">−</button>
                    <OrderInput label={`${f.name} to order for Wednesday`} value={order[f.id]} onChange={(v) => setOrder((o) => ({ ...o, [f.id]: v }))} />
                    <button type="button" onClick={() => bump(f.id, 1)} aria-label={`One more ${f.units}`} className="kz-press size-9 rounded-full border-2 border-ink bg-white text-lg font-bold">+</button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-ink-soft">Tip: two days of lunch is &ldquo;eaten a day&rdquo; × 2. Food still good on Wednesday counts too.</p>
      <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row">
        <button type="button" onClick={onClose} className="kz-sticker kz-press rounded-full bg-white px-6 py-3 font-semibold">Look at the kitchen</button>
        <button type="button" autoFocus onClick={onSend} className="kz-sticker kz-press font-kids flex-1 rounded-full bg-lime py-3 text-2xl text-white focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-[#ffd23b]">
          Send the order
        </button>
      </div>
    </Card>
  );
}

/** One of the player's orders next to the exact amount. */
function OrderCompare({ title, mine, exact }: { title: string; mine: Counts | null; exact: Counts | null }) {
  if (!mine || !exact) return null;
  return (
    <div className="mt-3 rounded-2xl bg-white p-3">
      <p className="font-semibold">
        Your {title} order ({orderAccuracy(mine, exact)}% exact), and the exact amount Kitchen Zero orders:
      </p>
      <ul className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
        {KITCHEN_FOODS.map((f) => (
          <li key={f.id} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1"><FoodIcon name={f.name} size={20} />{f.name}</span>
            <span className="tabular-nums">
              <span className={mine[f.id] === exact[f.id] ? "text-basil" : "text-tomato"}>{mine[f.id]}</span> · <b>{exact[f.id]}</b>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- before Monday: predict the order from the last four weeks ---------- */
/** One food's last four weeks: ordered, eaten, thrown away, as bars and in words. */
function PastFood({ id, value, setOrder }: { id: KitchenFoodId; value: number; setOrder: (fn: (o: Counts) => Counts) => void }) {
  const f = foodOf(id);
  const weeks = PAST_WEEKS.map((w) => w.find((x) => x.foodId === id)!);
  const scale = Math.max(...weeks.map((w) => Math.max(w.ordered, w.wanted)));
  const pct = (n: number) => `${(n / scale) * 100}%`;
  const binned = weeks.reduce((n, w) => n + w.leftOver, 0);
  const without = weeks.reduce((n, w) => n + w.without, 0);
  return (
    <li className="rounded-2xl border-2 border-ink/15 bg-white p-3">
      <div className="flex items-center gap-2">
        <FoodIcon name={f.name} size={32} />
        <span className="font-kids text-xl">{f.name}</span>
        <span className="ml-auto rounded-full bg-ink/5 px-2.5 py-0.5 text-xs font-semibold">Ordered every week: {f.habit}</span>
      </div>
      <ol className="mt-2 space-y-1.5">
        {weeks.map((w, i) => (
          <li key={i} className="grid grid-cols-[3.6rem_1fr] items-center gap-2 text-sm">
            <span className="text-xs font-semibold text-ink-soft">Week {i + 1}</span>
            <div>
              <div className="flex h-4 w-full overflow-hidden rounded-md bg-ink/5" aria-hidden>
                <span className="h-full bg-[#13a05a]" style={{ width: pct(w.eaten) }} />
                {w.leftOver > 0 && <span className="h-full bg-[#e2402a]" style={{ width: pct(w.leftOver) }} />}
                {w.without > 0 && <span className="kz-hatch h-full rounded-r-md border-2 border-dashed border-[#e2402a]" style={{ width: pct(w.without) }} />}
              </div>
              <p className="mt-0.5 text-xs leading-tight">
                <b className="text-[#0d7a43]">{w.eaten} eaten</b>
                {w.leftOver > 0 && <> · <b className="text-tomato">{w.leftOver} thrown away</b></>}
                {w.without > 0 && <> · <b className="text-tomato">{w.without} children wanted one, none left</b></>}
              </p>
            </div>
          </li>
        ))}
      </ol>
      <p className={`mt-2 rounded-xl px-2.5 py-1.5 text-xs font-semibold ${without ? "bg-[#ffe3db]" : "bg-[#fff1d6]"}`}>
        {without
          ? `Too little: ${without} times a child wanted ${f.units} and there were none.`
          : `Too much: ${binned} ${f.units} thrown away in four weeks.`}
      </p>
      <div className="mt-2 flex items-center justify-between gap-2 border-t-2 border-ink/10 pt-2">
        <span className="font-semibold">Your order</span>
        <OrderStepper id={id} value={value} setOrder={setOrder} label={`${f.name} to order for Monday`} />
      </div>
    </li>
  );
}

function OrderStepper({ id, value, setOrder, label }: { id: KitchenFoodId; value: number; setOrder: (fn: (o: Counts) => Counts) => void; label: string }) {
  const f = foodOf(id);
  const bump = (d: number) => setOrder((o) => ({ ...o, [id]: clampOrder(o[id] + d) }));
  return (
    <span className="flex items-center justify-center gap-1">
      <button type="button" onClick={() => bump(-1)} aria-label={`One fewer ${f.units}`} className="kz-press size-9 rounded-full border-2 border-ink bg-white text-lg font-bold">−</button>
      <OrderInput label={label} value={value} onChange={(v) => setOrder((o) => ({ ...o, [id]: v }))} />
      <button type="button" onClick={() => bump(1)} aria-label={`One more ${f.units}`} className="kz-press size-9 rounded-full border-2 border-ink bg-white text-lg font-bold">+</button>
    </span>
  );
}

function MondayOrder({ order, setOrder, onSend }: { order: Counts; setOrder: (fn: (o: Counts) => Counts) => void; onSend: () => void }) {
  const [hint, setHint] = useState(false);
  const missing = KITCHEN_FOODS.filter((f) => !order[f.id]);
  return (
    <Card label="Monday's order" wide="xl">
      <p className="text-xs font-bold tracking-[0.2em] text-ink-soft uppercase">Sunday night · the order sheet</p>
      <h2 className="font-kids text-4xl text-lime">Predict Monday&apos;s order</h2>
      <p className="mt-1">
        It arrives tomorrow morning and has to feed the children at <b>Monday and Tuesday</b> lunch. Look at the last four weeks: the kitchen
        ordered the same amount every week, out of habit. How much was eaten, and how much went in the bin?
      </p>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold" aria-hidden>
        <span className="flex items-center gap-1.5"><span className="inline-block h-3 w-5 rounded-sm bg-[#13a05a]" />eaten</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-3 w-5 rounded-sm bg-[#e2402a]" />thrown away</span>
        <span className="flex items-center gap-1.5"><span className="kz-hatch inline-block h-3 w-5 rounded-sm border-2 border-dashed border-[#e2402a]" />wanted, but none left</span>
      </p>
      <ul className="mt-3 grid gap-3 lg:grid-cols-2">
        {KITCHEN_FOODS.map((f) => (
          <PastFood key={f.id} id={f.id} value={order[f.id]} setOrder={setOrder} />
        ))}
      </ul>
      <div className="mt-2 text-sm">
        {hint ? (
          <p className="rounded-2xl bg-[#fff4c2] p-2.5">
            <b>Hint:</b> some weeks more children want it, some weeks fewer. Add up the four weeks and divide by 4: that&apos;s your best guess.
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
        Send Monday&apos;s order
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
  const accuracy = weekAccuracy(week);
  const picks = week.batchPicks;
  const stars = [
    { ok: accuracy >= 90, text: `Orders ${accuracy}% exact` },
    { ok: picks.total === 0 || picks.good === picks.total, text: `Oldest food first: ${picks.good} of ${picks.total}` },
    { ok: t.withoutLunch === 0 && t.wastedEur <= 3, text: t.withoutLunch ? `${t.withoutLunch} children went without` : `${eur(t.wastedEur)} wasted` },
  ];
  const won = stars.filter((s) => s.ok).length;
  const wastedBy = new Map<KitchenFoodId, number>();
  for (const o of week.outcomes) if (o.result === "wasted") wastedBy.set(o.foodId, (wastedBy.get(o.foodId) ?? 0) + o.eur);
  const tipsFor = [...wastedBy.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  const tips = [...tipsFor, ...KITCHEN_FOODS.map((f) => f.id)].filter((id, i, a) => a.indexOf(id) === i).slice(0, 2).map(fact);
  return (
    <Card label="Your week in the kitchen" wide>
      <h2 className="font-kids text-4xl text-lime sm:text-5xl">Friday! {won === 3 ? "A zero-waste week" : won === 2 ? "Nearly zero waste" : "Your week in the kitchen"}</h2>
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
      <OrderCompare title="Monday" mine={week.mondayOrder} exact={week.mondaySuggested} />
      <OrderCompare title="Wednesday" mine={week.order} exact={week.suggested} />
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
      {best !== null && <p className="mt-2 text-center text-sm text-ink-soft">Your best orders: {best}% exact</p>}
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
  choices,
  firstOf,
  onPick,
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
  choices: KitchenFoodId[];
  firstOf: (id: KitchenFoodId) => number | undefined;
  onPick: (id: number) => void;
  onAct: (id: number, s: Station) => void;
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

        {phase !== "start" && phase !== "monday" && phase !== "end" && (
          <section aria-label="On the counter">
            <h3 className="font-kids text-lg">On the counter · {SCHOOL_DAYS[Math.min(week.day, 3)]} {week.served ? "after lunch" : "morning"}</h3>
            {week.piles.length === 0 ? (
              <p className="mt-1 text-sm text-ink-soft">Nothing left. A zero-waste day!</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {week.piles.map((p) => {
                  const food = foodOf(p.foodId);
                  const stage = stageOf(food, p.age);
                  const choice = !week.served && choices.includes(p.foodId);
                  const isFirst = choice && firstOf(p.foodId) === p.id;
                  return (
                    <li key={p.id} className="rounded-2xl border-2 border-ink bg-white p-2">
                      <div className="flex items-center gap-2">
                        <FoodIcon name={food.name} size={32} />
                        <span className="min-w-0 flex-1">
                          <b>{unitsOf(p.units, p.foodId)}</b> <span className="text-xs text-ink-soft">from {SCHOOL_DAYS[p.batch]}</span>
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-bold text-white ${STAGE_CLASS[stage]}`}>{STAGE_TEXT[stage]}</span>
                      </div>
                      {choice && (
                        <button
                          type="button"
                          aria-pressed={isFirst}
                          onClick={() => onPick(p.id)}
                          className={`kz-press mt-2 w-full rounded-full border-2 border-ink py-1.5 text-sm font-bold ${isFirst ? "bg-[#ffd23b]" : "bg-white"}`}
                        >
                          {isFirst ? "✓ Lunch uses this batch first" : "Use this batch first at lunch"}
                        </button>
                      )}
                      {phase === "play" && (
                        <span className="mt-2 flex gap-1.5">
                          {STATIONS.map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => onAct(p.id, s.id)}
                              aria-label={`${s.label} the ${unitsOf(p.units, p.foodId)}${s.id === "cook" ? ` (${food.recipe})` : ""}`}
                              className="kz-press flex-1 rounded-full bg-row py-1.5 text-sm font-bold hover:bg-steel-dark focus-visible:outline-4 focus-visible:outline-scan"
                            >
                              <span aria-hidden>{s.icon}</span> {s.label}
                            </button>
                          ))}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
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
            <li>Each crate shows how many there are and how fresh: <b className="text-[#13a05a]">fresh</b>, <b className="text-[#e08a00]">getting old</b> or <b className="text-[#e2402a]">spoiled</b>.</li>
            <li>Morning: when a food has two batches, tap the one lunch should use first. Old food first!</li>
            <li>After lunch: drag food that&apos;s getting old to the oven, spoiled food to the compost. Fresh food can wait.</li>
            <li>Spoiled food left out at night goes in the bin by itself. Food left on Friday is wasted.</li>
            <li>Before Monday: predict the order from the last four weeks, enough for two lunches.</li>
            <li>Tuesday: order Wednesday&apos;s food, enough for two more lunches.</li>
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
