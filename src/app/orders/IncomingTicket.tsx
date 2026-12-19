"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { adjustOrder, adjustedMessage } from "@/domain/adjust";
import { fmtQty } from "@/domain/forecast";
import { fmtEur, fmtKg } from "@/domain/format";
import type { IncomingOrder } from "@/server/incoming";
import { FoodIcon } from "@/components/FoodIcon";
import { TelegramGlyph } from "@/components/TelegramGlyph";
import { BARS, SEND_ERRORS, shareLink, type TelegramInfo } from "./OrderPanel";

const dayLabel = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "Europe/Madrid", weekday: "short", day: "numeric", month: "short" });

type View = "theirs" | "adjusted";

/**
 * The order the supplier sent on Telegram for an upcoming day, printed as a ticket. "Adjust with
 * what was binned" cuts what usually goes in the bin; then the two can be compared and the
 * adjusted one sent back to the supplier.
 */
export function IncomingTicket({
  incoming,
  supplierName,
  restaurantName,
  prices,
  wasteRate,
  telegram,
}: {
  incoming: IncomingOrder;
  supplierName: string;
  restaurantName: string;
  prices: Record<number, number>;
  wasteRate: Record<number, number>;
  telegram: TelegramInfo;
}) {
  const router = useRouter();
  const alreadySent = incoming.lines.some((l) => Math.abs(l.nowKg - l.theirKg) > 0.01);
  const [adjusted, setAdjusted] = useState(alreadySent);
  const [view, setView] = useState<View>(alreadySent ? "adjusted" : "theirs");
  const [sent, setSent] = useState(alreadySent);
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const direct = telegram.connected && !!telegram.links[incoming.supplierId]?.linked;

  const theirs = incoming.lines.map((l) => ({ ingredientId: l.ingredientId, name: l.name, unit: l.unit, kg: l.theirKg }));
  const plan = sent
    ? incoming.lines.map((l) => ({ ingredientId: l.ingredientId, name: l.name, unit: l.unit, kg: l.theirKg, adjustedKg: l.nowKg, binnedPct: Math.round((wasteRate[l.ingredientId] ?? 0) * 100) }))
    : adjustOrder(theirs, wasteRate);
  const price = (id: number) => prices[id] ?? 0;
  const theirTotal = theirs.reduce((s, l) => s + l.kg * price(l.ingredientId), 0);
  const adjustedTotal = plan.reduce((s, l) => s + l.adjustedKg * price(l.ingredientId), 0);
  const savedKg = plan.reduce((s, l) => s + (l.kg - l.adjustedKg), 0);
  const changes = plan.filter((l) => Math.abs(l.adjustedKg - l.kg) > 0.01);
  const showAdjusted = adjusted && view === "adjusted";
  const day = dayLabel(incoming.date);

  async function send() {
    setNote(null);
    const text = adjusted && changes.length
      ? adjustedMessage(supplierName, restaurantName, day, plan)
      : `Hola ${supplierName}! ${restaurantName}'s order for ${day} is fine as you sent it. Thank you!`;
    if (direct) {
      setSending(true);
      const res = await fetch("/api/telegram/send", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ supplierId: incoming.supplierId, text }),
      }).catch(() => null);
      const data = (await res?.json().catch(() => ({}))) as { to?: string; error?: string };
      if (!res?.ok) {
        setSending(false);
        return setNote({ ok: false, text: SEND_ERRORS[data.error ?? ""] ?? "Couldn't send it. Try again." });
      }
      setNote({ ok: true, text: `Sent to ${data.to} on Telegram.` });
    } else {
      window.open(shareLink(text), "_blank", "noopener,noreferrer");
      setNote({ ok: true, text: `Telegram opened with the change typed in. Pick ${supplierName}'s chat and press send.` });
    }
    // book the new amounts, so stock and the bin numbers follow what's really coming
    if (adjusted && changes.length) {
      await fetch("/api/orders/incoming", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ supplierId: incoming.supplierId, lines: plan.map((l) => ({ ingredientId: l.ingredientId, kg: l.adjustedKg })) }),
      }).catch(() => null);
    }
    setSending(false);
    setSent(true);
    router.refresh();
  }

  const rows = showAdjusted ? plan : plan.map((l) => ({ ...l, adjustedKg: l.kg }));

  return (
    <article className="mx-auto max-w-xl" aria-label={`${supplierName}'s order for ${day}`}>
      <div className="relative z-10 flex h-14 items-center rounded-2xl bg-[#1c211c] px-6 shadow-lg">
        <div className="h-2.5 flex-1 rounded-full bg-black" />
        <span
          aria-hidden
          className={`ml-4 size-2.5 rounded-full ${sent ? "bg-[#3ddc84] shadow-[0_0_8px_#3ddc84]" : "rec-blink bg-lime shadow-[0_0_8px_#c5e81e]"}`}
        />
      </div>

      {/* re-keyed so the ticket prints again when the view changes */}
      <div
        key={showAdjusted ? "adjusted" : "theirs"}
        className="receipt-in relative mx-auto -mt-1 w-[92%] border-x-[1.5px] border-ink/70 bg-[#f6f3e7] px-5 pt-6 pb-5 font-mono text-ink drop-shadow-[0_10px_14px_rgba(0,0,0,0.16)] sm:px-8"
      >
        {sent && showAdjusted && (
          <span className="absolute top-16 right-4 rotate-[-10deg] rounded-md border-2 border-basil px-2 py-0.5 font-display text-lg font-bold text-basil opacity-80">
            Sent
          </span>
        )}
        <p className="text-center text-xs tracking-[0.2em] text-ink-soft uppercase">
          {showAdjusted ? "Adjusted order" : "Their order"} · {supplierName} → {restaurantName}
        </p>
        <p className="mt-1 text-center text-[11px] tracking-[0.15em] text-ink-soft uppercase">
          {showAdjusted ? "Cut by what went in the bin, last 4 weeks" : "As they sent it on Telegram"}
        </p>
        <hr className="my-4 border-t border-dashed border-ink/25" />
        <h3 className="text-center font-display text-4xl leading-[0.95] font-bold sm:text-5xl">
          Deliver
          <br />
          {day}.
        </h3>
        <hr className="my-4 border-t border-dashed border-ink/25" />

        <ol>
          {rows.map((l, i) => {
            const cut = Math.abs(l.adjustedKg - l.kg) > 0.01;
            return (
              <li key={l.ingredientId} className="flex items-center gap-3 border-b border-dashed border-ink/20 py-3 last:border-b-0">
                <span className="w-7 shrink-0 text-sm text-ink-soft">{String(i + 1).padStart(2, "0")}.</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold tracking-wide uppercase">{l.name}</span>
                  <span className="block text-sm text-ink-soft tabular-nums">
                    {cut && <s className="mr-1.5 opacity-60">{fmtQty(l.kg, l.unit)}</s>}
                    <span className={cut ? "font-bold text-ink" : ""}>{fmtQty(l.adjustedKg, l.unit)}</span> · {fmtEur(l.adjustedKg * price(l.ingredientId))}
                    {cut && <span className="ml-2 text-xs text-basil">{l.binnedPct}% binned</span>}
                  </span>
                </span>
                <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-white shadow-sm ring-1 ring-ink/10">
                  <FoodIcon name={l.name} size={34} />
                </span>
              </li>
            );
          })}
        </ol>

        <hr className="my-3 border-t border-dashed border-ink/25" />
        <dl className="space-y-1 text-sm tabular-nums">
          <div className="flex justify-between text-ink-soft">
            <dt>THEIR ORDER</dt>
            <dd>{fmtEur(theirTotal)}</dd>
          </div>
          {showAdjusted && savedKg >= 0.05 && (
            <div className="flex justify-between gap-3 font-semibold text-basil">
              <dt>NOT BOUGHT, NOT BINNED</dt>
              <dd className="text-right whitespace-nowrap">
                −{fmtKg(savedKg)}
                <span className="ml-1.5 text-xs font-normal">(−{fmtEur(theirTotal - adjustedTotal)})</span>
              </dd>
            </div>
          )}
        </dl>
        <hr className="my-3 border-t border-dashed border-ink/25" />
        <div className="flex items-baseline justify-between">
          <span className="text-2xl font-bold">TOTAL</span>
          <span className="text-3xl font-bold tabular-nums">{fmtEur(showAdjusted ? adjustedTotal : theirTotal)}</span>
        </div>
        <p className="mt-4 text-center text-sm leading-relaxed">
          {showAdjusted ? (
            savedKg > 0.05 ? (
              <>
                {fmtKg(savedKg)} less food bought
                <br />
                than they planned to bring.
              </>
            ) : (
              <>Nothing here usually goes in the bin.</>
            )
          ) : (
            <>
              {changes.length} of {plan.length} products usually
              <br />
              end up partly in the bin.
            </>
          )}
        </p>
        <hr className="my-4 border-t border-dashed border-ink/25" />
        <div aria-hidden className="mx-auto flex h-10 w-48 items-stretch justify-center gap-[2px]">
          {BARS.map((w, i) => (
            <span key={i} className="bg-ink" style={{ width: w }} />
          ))}
        </div>
        <p className="mt-1 text-center text-[11px] tracking-[0.3em] text-ink-soft">Nº T{String(incoming.messageId).padStart(5, "0")}</p>
        <svg aria-hidden className="absolute -bottom-[9px] -left-[1.5px] h-[10px] w-[calc(100%+3px)]" preserveAspectRatio="none">
          <defs>
            <pattern id={`teeth-in-${incoming.messageId}`} width="14" height="10" patternUnits="userSpaceOnUse">
              <path d="M0 0 L7 8 L14 0" fill="#f6f3e7" stroke="#133311" strokeOpacity="0.7" strokeWidth="1.5" strokeLinejoin="miter" />
            </pattern>
          </defs>
          <rect width="100%" height="10" fill={`url(#teeth-in-${incoming.messageId})`} />
        </svg>
      </div>

      <div className="mx-auto mt-8 w-[92%] space-y-2">
        {adjusted && (
          <div role="tablist" aria-label="Which order to show" className="grid grid-cols-2 rounded-full bg-row p-1 text-sm">
            {(["theirs", "adjusted"] as const).map((v) => (
              <button
                key={v}
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className="rounded-full py-2 font-semibold text-ink-soft aria-selected:bg-white aria-selected:text-ink aria-selected:shadow-sm"
              >
                {v === "theirs" ? "See their order" : "See adjusted order"}
              </button>
            ))}
          </div>
        )}
        <div className={`grid gap-2 ${adjusted ? "" : "sm:grid-cols-2"}`}>
          {!adjusted && (
            <button
              onClick={() => {
                setAdjusted(true);
                setView("adjusted");
              }}
              disabled={!changes.length}
              className="flex items-center justify-center gap-2 rounded-full bg-ink py-3.5 text-base font-bold text-white shadow-sm hover:bg-ink/90 disabled:opacity-50"
            >
              <span aria-hidden>✂</span>
              {changes.length ? "Adjust with what was binned" : "Nothing to adjust"}
            </button>
          )}
          <button
            onClick={send}
            disabled={sending}
            className="flex items-center justify-center gap-2 rounded-full bg-[#2AABEE] py-3.5 text-base font-bold text-white shadow-sm hover:brightness-95 disabled:opacity-60"
          >
            <TelegramGlyph className="size-5" />
            {sending ? "Sending…" : sent ? "Send it again" : adjusted ? `Send adjusted order to ${supplierName}` : `Send order to ${supplierName}`}
          </button>
        </div>
        <p className={`text-center text-xs ${note ? (note.ok ? "text-basil" : "text-tomato") : "text-ink-soft"}`} role="status">
          {note?.text ??
            (sent
              ? `${supplierName} has the adjusted order, and Deliveries shows the new amounts.`
              : adjusted
                ? `Tells ${supplierName} only what changes, and updates ${day}'s delivery.`
                : `${supplierName} sent this on Telegram. Adjust it before it's delivered, or send it back as it is.`)}
        </p>
      </div>
    </article>
  );
}
