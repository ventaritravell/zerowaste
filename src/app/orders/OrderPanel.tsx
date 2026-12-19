"use client";

import { useState } from "react";
import type { OrderLine } from "@/domain/orders";
import { fmtEur, fmtKg } from "@/domain/format";
import { fmtQty, orderMessage, whatsappLink } from "@/domain/forecast";
import { FoodIcon } from "@/components/FoodIcon";

export type OrderView = {
  id: number;
  status: "draft" | "accepted";
  weekStart: string;
  lines: OrderLine[];
  supplier: { id: number; name: string; email: string; phone: string | null };
};

const mondayLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { timeZone: "Europe/Madrid", weekday: "long", day: "numeric", month: "long" });
const shortDay = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Europe/Madrid", weekday: "short", day: "numeric", month: "short" });

export function OrderPanel({
  restaurantName,
  initial,
  prices = {},
  whatsappApi = false,
}: {
  restaurantName: string;
  initial: OrderView[];
  prices?: Record<number, number>;
  whatsappApi?: boolean;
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
    setOrders((prev) => [...prev.filter((o) => o.status === "accepted"), ...created]);
  }

  async function accept(id: number) {
    const res = await fetch(`/api/orders/${id}/accept`, { method: "POST" }).catch(() => null);
    if (res && !res.ok && res.status !== 409) return;
    setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, status: "accepted" } : o)));
  }

  if (!orders.length)
    return (
      <div className="py-6 text-center">
        <button onClick={generate} disabled={busy} className="rounded-full bg-ink px-6 py-3 font-bold text-white hover:bg-ink/90 disabled:opacity-50">
          {busy ? "Working it out…" : "Make next week's order"}
        </button>
        {error && <p className="mt-3 text-sm text-tomato">{error}</p>}
      </div>
    );

  return (
    <div>
      <div className="space-y-10">
        {orders.map((o) => (
          <Receipt key={o.id} order={o} prices={prices} restaurantName={restaurantName} whatsappApi={whatsappApi} onSent={() => accept(o.id)} />
        ))}
      </div>
      {orders.some((o) => o.status === "draft") && (
        <p className="mt-6 text-center text-xs text-ink-soft">
          Changed something in the kitchen?{" "}
          <button onClick={generate} disabled={busy} className="font-semibold text-ink underline underline-offset-2 disabled:opacity-50">
            {busy ? "Working it out…" : "Work the order out again"}
          </button>
        </p>
      )}
      {error && <p className="mt-3 text-center text-sm text-tomato">{error}</p>}
    </div>
  );
}

const SEND_ERRORS: Record<string, string> = {
  outside_24h: "WhatsApp only lets the shop write first within 24 h of the supplier's last message. Ask them to send a message, then send again.",
  not_allowed_recipient: "The test number can only write to numbers added in Meta's API Setup. Add this number there.",
  no_number: "Add the supplier's WhatsApp number first.",
  token_expired: "The WhatsApp access token has expired. Make a new one in Meta's API Setup and update WHATSAPP_TOKEN.",
  not_configured: "The shop's WhatsApp number isn't connected yet.",
};

// thin bars of different widths, like the barcode at the foot of a till ticket
const BARS = [2, 1, 3, 1, 1, 2, 1, 3, 2, 1, 1, 2, 3, 1, 2, 1, 1, 3, 1, 2, 2, 1, 3, 1, 1, 2, 1, 2, 3, 1, 1, 2];

function Receipt({
  order,
  prices,
  restaurantName,
  whatsappApi,
  onSent,
}: {
  order: OrderView;
  prices: Record<number, number>;
  restaurantName: string;
  whatsappApi: boolean;
  onSent: () => void;
}) {
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [phone, setPhone] = useState(order.supplier.phone ?? "");
  const [savedPhone, setSavedPhone] = useState(order.supplier.phone);
  const [editing, setEditing] = useState(!order.supplier.phone);
  const sent = order.status === "accepted";

  const lines = order.lines.filter((l) => l.nextKg > 0);
  const priceOf = (l: OrderLine) => prices[l.ingredientId] ?? 0;
  const usual = order.lines.reduce((s, l) => s + l.lastWeekKg * priceOf(l), 0);
  const total = order.lines.reduce((s, l) => s + l.nextKg * priceOf(l), 0);
  const cut = usual - total;
  const savedKg = order.lines.reduce((s, l) => s + l.savedKg, 0);
  const message = orderMessage(order.supplier.name, restaurantName, mondayLabel(order.weekStart), order.lines.map((l) => ({ ...l, unit: l.unit ?? "kg" })));

  async function savePhone(): Promise<string | null> {
    const res = await fetch(`/api/suppliers/${order.supplier.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phone: phone.trim() || null }),
    }).catch(() => null);
    if (!res?.ok) {
      setNote({ ok: false, text: "That doesn't look like a phone number. Include the country code, like +34 600 123 456." });
      return null;
    }
    const saved = ((await res.json()) as { phone: string | null }).phone;
    setSavedPhone(saved);
    setEditing(false);
    return saved;
  }

  /** The one action: send the order to the supplier on WhatsApp, then mark it booked. */
  async function send() {
    setNote(null);
    let to = savedPhone;
    if (phone.trim() && phone.trim() !== (savedPhone ?? "")) to = await savePhone();
    if (!to) return setNote({ ok: false, text: SEND_ERRORS.no_number });

    if (!whatsappApi) {
      window.open(whatsappLink(to, message), "_blank", "noopener,noreferrer");
      onSent();
      return setNote({ ok: true, text: "WhatsApp opened with the order typed in. Press send there." });
    }
    setSending(true);
    const res = await fetch("/api/whatsapp/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ supplierId: order.supplier.id, text: message }),
    }).catch(() => null);
    setSending(false);
    const data = (await res?.json().catch(() => ({}))) as { to?: string; error?: string };
    if (res?.ok) {
      onSent();
      return setNote({ ok: true, text: `Sent to +${data.to} on WhatsApp.` });
    }
    setNote({ ok: false, text: SEND_ERRORS[data.error ?? ""] ?? "Couldn't send it. Try again." });
  }

  return (
    <article className="mx-auto max-w-xl" aria-label={`Order for ${order.supplier.name}`}>
      {/* the printer the order comes out of */}
      <div className="relative z-10 flex h-14 items-center rounded-2xl bg-[#1c211c] px-6 shadow-lg">
        <div className="h-2.5 flex-1 rounded-full bg-black" />
        <span
          aria-hidden
          className={`ml-4 size-2.5 rounded-full ${sent ? "bg-[#3ddc84] shadow-[0_0_8px_#3ddc84]" : "rec-blink bg-lime shadow-[0_0_8px_#c5e81e]"}`}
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
              <li key={l.ingredientId} className="flex items-center gap-3 border-b border-dashed border-ink/20 py-3 last:border-b-0">
                <span className="w-7 shrink-0 text-sm text-ink-soft">{String(i + 1).padStart(2, "0")}.</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold tracking-wide uppercase">{l.name}</span>
                  <span className="block text-sm text-ink-soft tabular-nums">
                    {fmtQty(l.nextKg, unit)} · {fmtEur(l.nextKg * priceOf(l))}
                    {changed && (
                      <span className={`ml-2 text-xs ${diff < 0 ? "text-basil" : "text-tomato"}`}>
                        {diff < 0 ? "−" : "+"}
                        {fmtQty(Math.round(Math.abs(diff) * 10) / 10, unit)} vs usual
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
          {Math.abs(cut) >= 0.01 && (
            <div className={`flex justify-between gap-3 font-semibold ${cut > 0 ? "text-basil" : "text-tomato"}`}>
              <dt>{cut > 0 ? "NOT BOUGHT, NOT BINNED" : "EXTRA THIS WEEK"}</dt>
              <dd className="whitespace-nowrap">
                {cut > 0 ? "−" : "+"}
                {fmtEur(Math.abs(cut))}
              </dd>
            </div>
          )}
        </dl>
        <hr className="my-3 border-t border-dashed border-ink/25" />
        <div className="flex items-baseline justify-between">
          <span className="text-2xl font-bold">TOTAL</span>
          <span className="text-3xl font-bold tabular-nums">{fmtEur(total)}</span>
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
        <div aria-hidden className="mx-auto flex h-10 w-48 items-stretch justify-center gap-[2px]">
          {BARS.map((w, i) => (
            <span key={i} className="bg-ink" style={{ width: w }} />
          ))}
        </div>
        <p className="mt-1 text-center text-[11px] tracking-[0.3em] text-ink-soft">Nº {String(order.id).padStart(6, "0")}</p>
        {/* torn edge, outlined like the sides */}
        <svg aria-hidden className="absolute -bottom-[9px] -left-[1.5px] h-[10px] w-[calc(100%+3px)]" preserveAspectRatio="none">
          <defs>
            <pattern id={`teeth-${order.id}`} width="14" height="10" patternUnits="userSpaceOnUse">
              <path d="M0 0 L7 8 L14 0" fill="#f6f3e7" stroke="#133311" strokeOpacity="0.7" strokeWidth="1.5" strokeLinejoin="miter" />
            </pattern>
          </defs>
          <rect width="100%" height="10" fill={`url(#teeth-${order.id})`} />
        </svg>
      </div>

      {/* one way to send it */}
      <div className="mx-auto mt-8 w-[92%] space-y-2">
        {!sent && (editing || !savedPhone) && (
          <label className="flex items-center gap-2 rounded-full bg-row py-1 pr-1 pl-4 text-sm">
            <span className="shrink-0 text-ink-soft">{order.supplier.name}&apos;s WhatsApp</span>
            <input
              type="tel"
              inputMode="tel"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setNote(null);
              }}
              placeholder="+34 600 123 456"
              className="min-w-0 flex-1 rounded-full bg-white px-3 py-1.5 outline-none focus:ring-2 focus:ring-ink/30"
            />
          </label>
        )}
        <button
          onClick={send}
          disabled={sending}
          className="flex w-full items-center justify-center gap-2 rounded-full bg-[#25D366] py-3.5 text-base font-bold text-ink shadow-sm hover:brightness-95 disabled:opacity-60"
        >
          <svg viewBox="0 0 24 24" aria-hidden className="size-5" fill="currentColor">
            <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.3-.4.7-1.2.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.3.8 3.2.7a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .1-1.3c0-.1-.2-.2-.4-.3Z" />
          </svg>
          {sending ? "Sending…" : sent ? "Send it again on WhatsApp" : `Send order to ${order.supplier.name}`}
        </button>
        <p className={`text-center text-xs ${note ? (note.ok ? "text-basil" : "text-tomato") : "text-ink-soft"}`} role="status">
          {note?.text ??
            (savedPhone && !editing ? (
              <>
                To {savedPhone} ·{" "}
                <button onClick={() => setEditing(true)} className="underline underline-offset-2">
                  change number
                </button>
              </>
            ) : (
              "Sending it books the delivery."
            ))}
        </p>
      </div>
    </article>
  );
}
