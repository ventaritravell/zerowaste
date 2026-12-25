"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { FoodIcon } from "@/components/FoodIcon";
import { KIDS_FOODS, type KidsFood } from "@/domain/kidsFacts";
import {
  foodOf,
  handle,
  KITCHEN_FOODS,
  needed,
  newWeek,
  nextDay,
  ORDER_DAY,
  orderAccuracy,
  SCHOOL_DAYS,
  stageOf,
  weekTotals,
  type KitchenFoodId,
  type KitchenWeek as Week,
  type Outcome,
  type Station,
} from "@/domain/kitchenWeek";
import { KitchenScene, type ScenePile } from "./KitchenScene";

const FACTS = new Map(KIDS_FOODS.map((f) => [f.id, f]));
const fact = (id: KitchenFoodId) => FACTS.get(id) as KidsFood;
const eur = (n: number) => `€${n.toFixed(2)}`;
const STAGE_TEXT = { fresh: "fresh", old: "getting old", spoiled: "spoiled" } as const;

const STATION_BUTTONS: { id: Station; label: string; icon: string }[] = [
  { id: "cook", label: "Cook", icon: "🍳" },
  { id: "compost", label: "Compost", icon: "🌱" },
  { id: "bin", label: "Bin", icon: "🗑️" },
];

function outcomeText(o: Outcome): string {
  const f = foodOf(o.foodId);
  const n = `${o.units} ${f.units}`;
  switch (o.result) {
    case "saved":
      return `${f.recipe[0].toUpperCase()}${f.recipe.slice(1)}! ${n} saved (${eur(o.eur)}).`;
    case "good-compost":
      return `${n} composted for the school garden. Right place, but ${eur(o.eur)} of food was lost.`;
    case "too-late":
      return `Too late to cook: these ${f.units} are spoiled. Compost them.`;
    default:
      if (o.station === "compost")
        return `${n} composted, but they were still good: ${eur(o.eur)} wasted. Cook food before it spoils.`;
      return o.stage === "spoiled"
        ? `${n} in the bin: ${eur(o.eur)} wasted. Spoiled food can go to compost instead.`
        : `${n} in the bin, and they were still good: ${eur(o.eur)} wasted.`;
  }
}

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

type Phase = "start" | "play" | "order" | "end";

export function KitchenWeek({ slug, school }: { slug: string; school: string }) {
  const [phase, setPhase] = useState<Phase>("start");
  const [week, setWeek] = useState<Week>(newWeek);
  const [selected, setSelected] = useState<number | null>(null);
  /** where today starts in week.outcomes: results before it belong to earlier days */
  const [dayFrom, setDayFrom] = useState(0);
  const [order, setOrder] = useState<Record<KitchenFoodId, number>>(() => Object.fromEntries(KITCHEN_FOODS.map((f) => [f.id, f.startOrder])) as Record<KitchenFoodId, number>);
  const bestKey = `kz-kitchen-best-${slug}`;
  const best = useSyncExternalStore(subscribeBest, () => readBest(bestKey), () => null);
  const sectionRef = useRef<HTMLElement>(null);
  const dayTitleRef = useRef<HTMLHeadingElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const endDayRef = useRef<HTMLButtonElement>(null);
  /** where keyboard focus goes after the next render: a row of the list, or the day's title */
  const focusNext = useRef<number | "day" | null>(null);
  useEffect(() => {
    const target = focusNext.current;
    if (target === null) return;
    focusNext.current = null;
    if (target === "day") return dayTitleRef.current?.focus();
    const rows = listRef.current?.querySelectorAll("li");
    const row = rows && rows.length > 0 ? rows[Math.min(target, rows.length - 1)] : null;
    (row?.querySelector("button") ?? endDayRef.current)?.focus();
  }, [week, phase]);


  const piles: ScenePile[] = useMemo(
    () => week.piles.map((p) => ({ id: p.id, foodId: p.foodId, units: p.units, stage: stageOf(foodOf(p.foodId), p.age) })),
    [week.piles],
  );
  const today = week.outcomes.slice(dayFrom);
  const last = today.filter((o) => o.station !== "auto-bin").at(-1);
  const lastIsMine = !!last;
  const overnight = today.filter((o) => o.station === "auto-bin");
  const totals = weekTotals(week);

  /** from the buttons under the 3D view: keep the keyboard on the next pile */
  function actFromList(index: number, id: number, station: Station) {
    focusNext.current = index;
    act(id, station);
  }

  function act(id: number | null, station: Station) {
    if (id === null) return;
    setWeek((w) => handle(w, id, station));
    setSelected(null);
  }

  function start() {
    setWeek(newWeek());
    setDayFrom(0);
    setOrder(Object.fromEntries(KITCHEN_FOODS.map((f) => [f.id, f.startOrder])) as Record<KitchenFoodId, number>);
    setSelected(null);
    setPhase("play");
    focusNext.current = "day";
    requestAnimationFrame(() => sectionRef.current?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
  }

  function endDay() {
    const next = nextDay(week);
    setWeek(next);
    setDayFrom(week.outcomes.length);
    setSelected(null);
    focusNext.current = "day";
    if (next.day >= ORDER_DAY) setPhase("order");
  }

  function sendOrder() {
    const score = orderAccuracy(order);
    if (best === null || score > best) writeBest(bestKey, score);
    setPhase("end");
  }

  if (phase === "start") {
    return (
      <section aria-labelledby="kw-title" className="rounded-3xl bg-ink p-6 text-white sm:p-8">
        <h2 id="kw-title" className="font-display text-4xl font-extrabold">Kitchen Week</h2>
        <p className="mt-2 text-lg text-white/80">You run the {school} kitchen for one week.</p>
        <ul className="mt-4 space-y-2 text-white/75">
          <li><b className="text-white">Monday and Wednesday:</b> half the order arrives each time. After each lunch, some food is left on the counter.</li>
          <li><b className="text-white">Every day:</b> drag leftovers to the oven to cook them, to the compost, or to the bin. Or keep them for tomorrow, but watch them go off.</li>
          <li><b className="text-white">Friday:</b> food still on the counter after Thursday is wasted. Write next week&apos;s order so there is none.</li>
        </ul>
        <button type="button" onClick={start} className="mt-6 w-full rounded-full bg-lime py-4 font-display text-xl font-bold hover:bg-lime/90 focus-visible:outline-4 focus-visible:outline-scan">
          Start the week
        </button>
        {best !== null && <p className="mt-3 text-center text-sm text-white/60">Your best order: {best}% exact</p>}
      </section>
    );
  }

  if (phase === "order") return <OrderBoard week={week} order={order} setOrder={setOrder} onSend={sendOrder} />;
  if (phase === "end") return <Results week={week} order={order} best={best} onAgain={start} />;

  const dayName = SCHOOL_DAYS[week.day];
  const isThursday = week.day === ORDER_DAY - 1;
  const ateLine = KITCHEN_FOODS.filter((f) => week.eaten[f.id] > 0).length;
  const ranOutToday = KITCHEN_FOODS.filter((f) => week.ranOut[f.id] > 0);

  return (
    <section ref={sectionRef} aria-label="Kitchen Week" className="scroll-mt-2 space-y-3 rounded-3xl bg-ink p-3 text-white sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
        <h2 ref={dayTitleRef} tabIndex={-1} className="font-display text-2xl font-extrabold outline-none">
          {dayName} · after lunch
        </h2>
        <p className="text-sm tabular-nums">
          <span className="text-gain">Saved {eur(totals.savedEur)}</span> · <span className="text-[#ff8a75]">Wasted {eur(totals.wastedEur)}</span>
        </p>
      </div>

      <KitchenScene piles={piles} selected={selected} onSelect={setSelected} onDrop={(id, s) => act(id, s)} />


      <div aria-live="polite" className="min-h-[5.5rem]">
        {!lastIsMine && overnight.length > 0 && (
          <p className="rounded-2xl bg-[#3a1d18] p-3 text-sm text-[#ffd3c9]">
            Overnight, spoiled food went in the bin:{" "}
            {overnight.map((o) => `${o.units} ${foodOf(o.foodId).units}`).join(", ")} ({eur(overnight.reduce((n, o) => n + o.eur, 0))} wasted).
          </p>
        )}
        {!lastIsMine && overnight.length === 0 && (
          <p className="rounded-2xl border border-white/10 p-3 text-sm text-white/70">
            Lunch is over. Food that&apos;s <b className="text-[#ffd27a]">getting old</b> is perfect for cooking. <b className="text-[#ff8a75]">Spoiled</b> food goes to the compost.
          </p>
        )}
        {lastIsMine && last && (
          <div key={week.outcomes.length} className="food-pop rounded-2xl bg-white p-3 text-ink">
            <p className="font-display font-bold">{outcomeText(last)}</p>
            <p className="mt-0.5 text-sm">
              {fact(last.foodId).fact}
              {fact(last.foodId).source && (
                <>
                  {" "}
                  <a href={fact(last.foodId).source!.url} target="_blank" rel="noreferrer" className="text-ink-soft underline">Source: {fact(last.foodId).source!.name}</a>
                </>
              )}
            </p>
            <p className="mt-0.5 text-sm text-basil">Tip: {fact(last.foodId).tip}</p>
          </div>
        )}
      </div>

      <div className="rounded-2xl bg-white/6 p-3">
        <h3 className="font-display text-lg font-bold">Left on the counter</h3>
        {ateLine > 0 && ranOutToday.length > 0 && (
          <p className="mt-1 text-sm text-[#ffb4a6]">Ran out this week: {ranOutToday.map((f) => f.name.toLowerCase()).join(", ")}. Some children went without.</p>
        )}
        {piles.length === 0 ? (
          <p className="mt-2 text-sm text-white/70">Nothing left. That&apos;s a zero-waste day!</p>
        ) : (
          <ul ref={listRef} className="mt-2 space-y-2">
            {piles.map((p, index) => {
              const f = foodOf(p.foodId);
              const isSel = selected === p.id;
              return (
                <li key={p.id} className={`flex flex-wrap items-center gap-2 rounded-2xl bg-white p-2 text-ink ${isSel ? "ring-4 ring-lime" : ""}`}>
                  <FoodIcon name={f.name} size={36} />
                  <span className="min-w-0 flex-1">
                    <b>{p.units} {f.units}</b>{" "}
                    <span className={`text-sm font-semibold ${p.stage === "fresh" ? "text-basil" : p.stage === "old" ? "text-[#a46a00]" : "text-tomato"}`}>{STAGE_TEXT[p.stage]}</span>
                  </span>
                  <span className="flex gap-1.5">
                    {STATION_BUTTONS.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => actFromList(index, p.id, s.id)}
                        aria-label={`${s.label} the ${p.units} ${f.units}${s.id === "cook" ? ` (${f.recipe})` : ""}`}
                        title={s.id === "cook" ? `Cook: ${f.recipe}` : s.label}
                        className="rounded-full bg-row px-3 py-2 text-sm font-bold hover:bg-steel-dark focus-visible:outline-4 focus-visible:outline-scan"
                      >
                        <span aria-hidden>{s.icon}</span> {s.label}
                      </button>
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <button ref={endDayRef} type="button" onClick={endDay} className="w-full rounded-full bg-lime py-4 font-display text-lg font-bold hover:bg-lime/90 focus-visible:outline-4 focus-visible:outline-scan">
        {isThursday ? "Friday: write next week's order →" : `End ${dayName} → next day`}
      </button>
      {piles.some((p) => p.stage === "spoiled") && <p className="text-center text-xs text-[#ffb4a6]">Spoiled food left out tonight goes in the bin by itself.</p>}
    </section>
  );
}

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
      className="w-14 rounded-lg border border-ink/15 bg-white py-1.5 text-center font-bold tabular-nums"
    />
  );
}

function OrderBoard({
  week,
  order,
  setOrder,
  onSend,
}: {
  week: Week;
  order: Record<KitchenFoodId, number>;
  setOrder: (fn: (o: Record<KitchenFoodId, number>) => Record<KitchenFoodId, number>) => void;
  onSend: () => void;
}) {
  const bump = (id: KitchenFoodId, d: number) => setOrder((o) => ({ ...o, [id]: clampOrder(o[id] + d) }));
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => titleRef.current?.focus(), []);
  const leftOver = week.outcomes.filter((o) => o.station === "left-over");
  return (
    <section aria-labelledby="order-title" className="rounded-3xl bg-ink p-4 text-white sm:p-6">
      <div className="rounded-2xl bg-[#fffdf5] p-4 text-ink shadow-lg sm:p-5">
        <h2 id="order-title" ref={titleRef} tabIndex={-1} className="font-display text-2xl font-extrabold outline-none">
          Friday · next week&apos;s order
        </h2>
        {leftOver.length > 0 && (
          <p className="mt-2 rounded-xl bg-[#fde8e4] p-2.5 text-sm text-[#8a2a17]">
            Still on the counter after Thursday&apos;s lunch, so wasted:{" "}
            {leftOver.map((o) => `${o.units} ${foodOf(o.foodId).units}`).join(", ")} ({eur(leftOver.reduce((n, o) => n + o.eur, 0))}).
          </p>
        )}
        <p className="mt-2 text-sm text-ink-soft">The children eat the same every week. Order what they wanted, no more, no less.</p>
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="text-left text-ink-soft">
              <th className="py-1 font-semibold">Food</th>
              <th className="py-1 text-right font-semibold">Bought</th>
              <th className="py-1 text-right font-semibold">Wanted at lunch</th>
              <th className="py-1 text-center font-semibold">Next week</th>
            </tr>
          </thead>
          <tbody>
            {KITCHEN_FOODS.map((f) => (
              <tr key={f.id} className="border-t border-ink/8">
                <td className="py-2">
                  <span className="flex items-center gap-2">
                    <FoodIcon name={f.name} size={28} />
                    <span>
                      {f.name}
                      {week.ranOut[f.id] > 0 && <span className="block text-xs text-tomato">ran out: {week.ranOut[f.id]} short</span>}
                    </span>
                  </span>
                </td>
                <td className="py-2 text-right tabular-nums">{week.delivered[f.id]}</td>
                <td className="py-2 text-right tabular-nums">{week.eaten[f.id] + week.ranOut[f.id]}</td>
                <td className="py-2">
                  <span className="flex items-center justify-center gap-1">
                    <button type="button" onClick={() => bump(f.id, -1)} aria-label={`One fewer ${f.units}`} className="size-9 rounded-full bg-row text-lg font-bold hover:bg-steel-dark focus-visible:outline-4 focus-visible:outline-scan">−</button>
                    <OrderInput
                      label={`${f.name} to order next week`}
                      value={order[f.id]}
                      onChange={(v) => setOrder((o) => ({ ...o, [f.id]: v }))}
                    />
                    <button type="button" onClick={() => bump(f.id, 1)} aria-label={`One more ${f.units}`} className="size-9 rounded-full bg-row text-lg font-bold hover:bg-steel-dark focus-visible:outline-4 focus-visible:outline-scan">+</button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-ink-soft">&ldquo;Wanted at lunch&rdquo; counts every child who asked for it, even on days it had run out.</p>
      </div>
      <button type="button" onClick={onSend} className="mt-4 w-full rounded-full bg-lime py-4 font-display text-lg font-bold hover:bg-lime/90 focus-visible:outline-4 focus-visible:outline-scan">
        Send the order
      </button>
    </section>
  );
}

function Results({ week, order, best, onAgain }: { week: Week; order: Record<KitchenFoodId, number>; best: number | null; onAgain: () => void }) {
  const t = weekTotals(week);
  const accuracy = orderAccuracy(order);
  const resTitleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => resTitleRef.current?.focus(), []);
  const extra = (o: Record<KitchenFoodId, number>) => KITCHEN_FOODS.reduce((n, f) => n + Math.max(0, o[f.id] - needed(f)) * f.unitEur, 0);
  const before = extra(week.delivered);
  const after = extra(order);
  const wastedBy = new Map<KitchenFoodId, number>();
  for (const o of week.outcomes) if (o.result !== "saved") wastedBy.set(o.foodId, (wastedBy.get(o.foodId) ?? 0) + o.eur);
  const tipsFor = [...wastedBy.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  const tips = [...tipsFor, ...KITCHEN_FOODS.map((f) => f.id)].filter((id, i, a) => a.indexOf(id) === i).slice(0, 3).map(fact);

  return (
    <section aria-labelledby="res-title" className="rounded-3xl bg-ink p-6 text-white sm:p-8">
      <h2 id="res-title" ref={resTitleRef} tabIndex={-1} className="font-display text-3xl font-extrabold outline-none">Your order: {accuracy}% exact</h2>
      {best !== null && <p className="text-white/60">Your best: {best}%</p>}
      <dl className="mt-4 grid grid-cols-3 gap-2">
        <div className="rounded-2xl bg-white/8 p-3">
          <dt className="text-xs text-white/65">Food saved</dt>
          <dd className="font-display text-2xl font-bold text-gain">{eur(t.savedEur)}</dd>
        </div>
        <div className="rounded-2xl bg-white/8 p-3">
          <dt className="text-xs text-white/65">Composted</dt>
          <dd className="font-display text-2xl font-bold">{eur(t.compostedEur)}</dd>
        </div>
        <div className="rounded-2xl bg-white/8 p-3">
          <dt className="text-xs text-white/65">Wasted</dt>
          <dd className="font-display text-2xl font-bold text-tomato">{eur(t.wastedEur)}</dd>
        </div>
      </dl>

      <div className="mt-4 rounded-2xl bg-white p-4 text-ink">
        <p className="font-display font-bold">
          {after < before
            ? `Your order leaves ${eur(before - after)} less extra food than this week's.`
            : "Your order buys as much extra food as this week's. Try ordering what the children ate."}
        </p>
        <p className="mt-1 text-sm text-ink-soft">Kitchen Zero orders the exact amount for you, from what goes in the bin each week:</p>
        <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
          {KITCHEN_FOODS.map((f) => (
            <li key={f.id} className="flex justify-between gap-2">
              <span>{f.name}</span>
              <span className="tabular-nums">
                you {order[f.id]} · <b>{needed(f)}</b>
              </span>
            </li>
          ))}
        </ul>
      </div>

      <h3 className="mt-6 font-display text-xl font-bold">Try this at home</h3>
      <ul className="mt-2 space-y-2">
        {tips.map((f) => (
          <li key={f.id} className="flex items-center gap-3 rounded-2xl bg-white p-3 text-ink">
            <FoodIcon name={f.name} size={36} />
            <span className="text-sm">{f.tip}</span>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onAgain} className="mt-6 w-full rounded-full bg-lime py-4 font-display text-xl font-bold hover:bg-lime/90 focus-visible:outline-4 focus-visible:outline-scan">
        Play another week
      </button>
    </section>
  );
}
