"use client";

import { useState } from "react";
import type { OrderLine } from "@/domain/orders";
import { fmtEur, fmtKg } from "@/domain/format";
import Link from "next/link";
import { fmtQty, orderMessage } from "@/domain/forecast";
import { TelegramGlyph } from "@/components/TelegramGlyph";
import { FoodIcon } from "@/components/FoodIcon";
import type { IncomingOrder } from "@/server/incoming";
import { IncomingTicket } from "./IncomingTicket";

export type OrderView = {
  id: number;
  status: "draft" | "accepted";
  weekStart: string;
  lines: OrderLine[];
  supplier: { id: number; name: string; email: string; phone: string | null };
};

const mondayLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    timeZone: "Europe/Madrid",
    weekday: "long",
    day: "numeric",
    month: "long",
  });
const shortDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    timeZone: "Europe/Madrid",
    weekday: "short",
    day: "numeric",
    month: "short",
  });

export function OrderPanel({
  restaurantName,
  initial,
  prices = {},
  telegram = { connected: false, links: {} },
  incoming = {},
  wasteRate = {},
}: {
  restaurantName: string;
  initial: OrderView[];
  prices?: Record<number, number>;
  /** the shop's Telegram bot, and each supplier's link to it */
  telegram?: TelegramInfo;
  /** each supplier's own order for an upcoming day, sent on Telegram */
  incoming?: Record<number, IncomingOrder>;
  /** share of what was bought that went in the bin, last 4 weeks, by ingredient */
  wasteRate?: Record<number, number>;
}) {
  const [orders, setOrders] = useState<OrderView[]>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function generate() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/orders", { method: "POST" });
    setBusy(false);
    if (!res.ok) return setError("Couldn't make the order. Try again.");
    const { orders: created } = (await res.json()) as {
      orders: Array<Omit<OrderView, "weekStart"> & { weekStart: string }>;
    };
    // keep accepted orders, replace drafts
    setOrders((prev) => [
      ...prev.filter((o) => o.status === "accepted"),
      ...created,
    ]);
  }

  async function accept(id: number) {
    if (!(await acceptOrder(id))) return;
    setOrders((prev) =>
      prev.map((o) => (o.id === id ? { ...o, status: "accepted" } : o)),
    );
  }

  if (!orders.length)
    return (
      <div className="py-6 text-center">
        <button
          onClick={generate}
          disabled={busy}
          className="rounded-full bg-ink px-6 py-3 font-bold text-white hover:bg-ink/90 disabled:opacity-50"
        >
          {busy ? "Working it out…" : "Make next week's order"}
        </button>
        {error && <p className="mt-3 text-sm text-tomato">{error}</p>}
      </div>
    );

  return (
    <div>
      <div className="space-y-10">
        {orders.map((o) =>
          incoming[o.supplier.id] ? (
            <IncomingTicket
              key={o.id}
              incoming={incoming[o.supplier.id]}
              supplierName={o.supplier.name}
              restaurantName={restaurantName}
              prices={prices}
              wasteRate={wasteRate}
              telegram={telegram}
            />
          ) : (
            <Receipt
              key={o.id}
              order={o}
              prices={prices}
              restaurantName={restaurantName}
              telegram={telegram}
              onSent={() => accept(o.id)}
            />
          ),
        )}
      </div>
      {orders.some((o) => o.status === "draft") && (
        <p className="mt-6 text-center text-xs text-ink-soft">
          Changed something in the kitchen?{" "}
          <button
            onClick={generate}
            disabled={busy}
            className="font-semibold text-ink underline underline-offset-2 disabled:opacity-50"
          >
            {busy ? "Working it out…" : "Work the order out again"}
          </button>
        </p>
      )}
      {error && <p className="mt-3 text-center text-sm text-tomato">{error}</p>}
    </div>
  );
}

export type TelegramInfo = {
  connected: boolean;
  links: Record<number, { link: string | null; linked: boolean }>;
};

export const SEND_ERRORS: Record<string, string> = {
  not_linked:
    "This supplier hasn't opened your bot yet. Send them their link (menu → Telegram).",
  blocked:
    "Telegram didn't deliver it: the supplier may have stopped the bot. Ask them to open their link again.",
  token_expired:
    "Your bot's token stopped working. Paste a new one on the Telegram page (menu → Telegram).",
  not_configured:
    "Telegram isn't connected yet. Connect it on the Telegram page (menu → Telegram).",
};

/** Opens Telegram with the order typed in; the owner picks the chat and presses send. */
export const shareLink = (text: string) =>
  `https://t.me/share/url?url=${encodeURIComponent(text)}`;

// thin bars of different widths, like the barcode at the foot of a till ticket
export const BARS = [
  2, 1, 3, 1, 1, 2, 1, 3, 2, 1, 1, 2, 3, 1, 2, 1, 1, 3, 1, 2, 2, 1, 3, 1, 1, 2,
  1, 2, 3, 1, 1, 2,
];

/**
 * The one action on an order: send it to the supplier on Telegram, then mark it booked.
 * With the bot connected and the supplier linked it sends directly; otherwise it opens Telegram
 * with the order typed in. Orders and Today both use this.
 */
export function useSendOrder(order: OrderView, restaurantName: string, telegram: TelegramInfo, onSent: () => void) {
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const link = telegram.links[order.supplier.id];
  const direct = telegram.connected && !!link?.linked;
  const sent = order.status === "accepted";
  const message = orderMessage(
    order.supplier.name,
    restaurantName,
    mondayLabel(order.weekStart),
    order.lines.map((l) => ({ ...l, unit: l.unit ?? "kg" })),
  );

  async function send() {
    setNote(null);
    if (!direct) {
      window.open(shareLink(message), "_blank", "noopener,noreferrer");
      onSent();
      return setNote({
        ok: true,
        text: `Telegram opened with the order typed in. Pick ${order.supplier.name}'s chat and press send.`,
      });
    }
    setSending(true);
    const res = await fetch("/api/telegram/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ supplierId: order.supplier.id, text: message }),
    }).catch(() => null);
    setSending(false);
    const data = (await res?.json().catch(() => ({}))) as {
      to?: string;
      error?: string;
    };
    if (res?.ok) {
      onSent();
      return setNote({ ok: true, text: `Sent to ${data.to} on Telegram.` });
    }
    setNote({
      ok: false,
      text: SEND_ERRORS[data.error ?? ""] ?? "Couldn't send it. Try again.",
    });
  }

  return { sending, note, send, direct, sent, link };
}

/** Marks an order booked on the server; a second accept (409) counts as booked too. */
export async function acceptOrder(id: number) {
  const res = await fetch(`/api/orders/${id}/accept`, { method: "POST" }).catch(() => null);
  return !(res && !res.ok && res.status !== 409);
}

function Receipt({
  order,
  prices,
  restaurantName,
  telegram,
  onSent,
}: {
  order: OrderView;
  prices: Record<number, number>;
  restaurantName: string;
  telegram: TelegramInfo;
  onSent: () => void;
}) {
  const { sending, note, send, direct, sent } = useSendOrder(order, restaurantName, telegram, onSent);
  const lines = order.lines.filter((l) => l.nextKg > 0);
  const priceOf = (l: OrderLine) => prices[l.ingredientId] ?? 0;
  const usual = order.lines.reduce((s, l) => s + l.lastWeekKg * priceOf(l), 0);
  const total = order.lines.reduce((s, l) => s + l.nextKg * priceOf(l), 0);
  const cut = usual - total;
  const kgCut = order.lines.reduce((s, l) => s + l.lastWeekKg - l.nextKg, 0);
  const savedKg = order.lines.reduce((s, l) => s + l.savedKg, 0);

  return (
    <article
      className="mx-auto max-w-xl"
      aria-label={`Order for ${order.supplier.name}`}
    >
      {/* the printer the order comes out of */}
      <div className="relative z-10 flex h-14 items-center rounded-2xl bg-ink-2 px-6 shadow-lg">
        <div className="h-2.5 flex-1 rounded-full bg-black" />
        <span
          aria-hidden
          className={`ml-4 size-2.5 rounded-full ${sent ? "bg-[#3ddc84] shadow-[0_0_8px_#3ddc84]" : "rec-blink bg-lime shadow-[0_0_8px_#3340ff]"}`}
        />
      </div>

      <div className="receipt-in relative mx-auto -mt-1 w-[92%] bg-[#f6f3e7] border-x-[1.5px] border-ink/70 px-5 pt-6 pb-5 font-mono text-ink drop-shadow-[0_10px_14px_rgba(0,0,0,0.16)] sm:px-8">
        {sent && (
          <span className="absolute top-16 right-4 rotate-[-10deg] rounded-md border-2 border-basil px-2 py-0.5 font-display text-lg font-bold text-basil opacity-80">
            Sent
          </span>
        )}
        <p className="text-center text-xs tracking-[0.2em] text-ink-soft uppercase">
          Order · {restaurantName} → {order.supplier.name}
        </p>
        <hr className="my-4 border-t border-dashed border-ink/25" />
        <h3 className="text-center font-display text-4xl leading-[0.95] font-bold sm:text-5xl">
          Deliver
          <br />
          {shortDay(order.weekStart)}.
        </h3>
        <hr className="my-4 border-t border-dashed border-ink/25" />

        <ol>
          {lines.map((l, i) => {
            const unit = l.unit ?? "kg";
            const diff = l.nextKg - l.lastWeekKg;
            const changed = Math.abs(diff) > 0.05;
            return (
              <li
                key={l.ingredientId}
                className="flex items-center gap-3 border-b border-dashed border-ink/20 py-3 last:border-b-0"
              >
                <span className="w-7 shrink-0 text-sm text-ink-soft">
                  {String(i + 1).padStart(2, "0")}.
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold tracking-wide uppercase">
                    {l.name}
                  </span>
                  <span className="block text-sm text-ink-soft tabular-nums">
                    {fmtQty(l.nextKg, unit)} · {fmtEur(l.nextKg * priceOf(l))}
                    {changed && (
                      <span
                        className={`ml-2 text-xs ${diff < 0 ? "text-basil" : "text-tomato"}`}
                      >
                        {diff < 0 ? "−" : "+"}
                        {fmtQty(Math.round(Math.abs(diff) * 10) / 10, unit)} vs
                        usual
                      </span>
                    )}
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
            <dt>USUAL WEEK</dt>
            <dd>{fmtEur(usual)}</dd>
          </div>
          {Math.abs(kgCut) >= 0.05 && (
            <div
              className={`flex justify-between gap-3 font-semibold ${kgCut > 0 ? "text-basil" : "text-tomato"}`}
            >
              <dt>{kgCut > 0 ? "NOT BOUGHT, NOT BINNED" : "EXTRA THIS WEEK"}</dt>
              <dd className="text-right whitespace-nowrap">
                {kgCut > 0 ? "−" : "+"}
                {fmtKg(Math.abs(kgCut))}
                <span className="ml-1.5 text-xs font-normal">
                  ({cut > 0 ? "−" : "+"}
                  {fmtEur(Math.abs(cut))})
                </span>
              </dd>
            </div>
          )}
        </dl>
        <hr className="my-3 border-t border-dashed border-ink/25" />
        <div className="flex items-baseline justify-between">
          <span className="text-2xl font-bold">TOTAL</span>
          <span className="text-3xl font-bold tabular-nums">
            {fmtEur(total)}
          </span>
        </div>
        <p className="mt-4 text-center text-sm leading-relaxed">
          {savedKg > 0.05 ? (
            <>
              {fmtKg(savedKg)} less food bought
              <br />
              than a usual week.
            </>
          ) : (
            <>
              The same as a usual week:
              <br />
              nothing is going in the bin.
            </>
          )}
        </p>
        <hr className="my-4 border-t border-dashed border-ink/25" />
        <div
          aria-hidden
          className="mx-auto flex h-10 w-48 items-stretch justify-center gap-[2px]"
        >
          {BARS.map((w, i) => (
            <span key={i} className="bg-ink" style={{ width: w }} />
          ))}
        </div>
        <p className="mt-1 text-center text-[11px] tracking-[0.3em] text-ink-soft">
          Nº {String(order.id).padStart(6, "0")}
        </p>
        {/* torn edge, outlined like the sides */}
        <svg
          aria-hidden
          className="absolute -bottom-[9px] -left-[1.5px] h-[10px] w-[calc(100%+3px)]"
          preserveAspectRatio="none"
        >
          <defs>
            <pattern
              id={`teeth-${order.id}`}
              width="14"
              height="10"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M0 0 L7 8 L14 0"
                fill="#f6f3e7"
                stroke="#0b0d12"
                strokeOpacity="0.7"
                strokeWidth="1.5"
                strokeLinejoin="miter"
              />
            </pattern>
          </defs>
          <rect width="100%" height="10" fill={`url(#teeth-${order.id})`} />
        </svg>
      </div>

      {/* one way to send it */}
      <div className="mx-auto mt-8 w-[92%] space-y-2">
        <button
          onClick={send}
          disabled={sending}
          className="flex w-full items-center justify-center gap-2 rounded-full bg-[#2AABEE] py-3.5 text-base font-bold text-white shadow-sm hover:brightness-110 disabled:opacity-60"
        >
          <TelegramGlyph className="size-5" />
          {sending
            ? "Sending…"
            : sent
              ? "Send it again on Telegram"
              : `Send order to ${order.supplier.name}`}
        </button>
        <p
          className={`text-center text-xs ${note ? (note.ok ? "text-basil" : "text-tomato") : "text-ink-soft"}`}
          role="status"
        >
          {note?.text ??
            (direct ? (
              "Goes straight to their Telegram chat, and books the delivery."
            ) : telegram.connected ? (
              <>
                {order.supplier.name} hasn&apos;t opened your bot yet, so
                you&apos;ll pick the chat yourself.{" "}
                <Link href="/telegram" className="underline underline-offset-2">
                  Send them their link
                </Link>
              </>
            ) : (
              <>
                Opens Telegram with the order typed in.{" "}
                <Link href="/telegram" className="underline underline-offset-2">
                  Connect a bot
                </Link>{" "}
                to send it in one tap.
              </>
            ))}
        </p>
      </div>
    </article>
  );
}
