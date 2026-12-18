"use client";

import { useState } from "react";
import { orderCsv, orderEmail, type OrderLine } from "@/domain/orders";
import { fmtKg } from "@/domain/format";
import { fmtQty, orderMessage, whatsappLink } from "@/domain/forecast";

export type OrderView = {
  id: number;
  status: "draft" | "accepted";
  weekStart: string;
  lines: OrderLine[];
  supplier: { id: number; name: string; email: string; phone: string | null };
};

const mondayLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { timeZone: "Europe/Madrid", weekday: "long", day: "numeric", month: "long" });

export function OrderPanel({ restaurantName, initial, whatsappApi = false }: { restaurantName: string; initial: OrderView[]; whatsappApi?: boolean }) {
  const [orders, setOrders] = useState<OrderView[]>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function generate() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/orders", { method: "POST" });
    setBusy(false);
    if (!res.ok) return setError("Couldn't generate the order. Try again.");
    const { orders: created } = (await res.json()) as {
      orders: Array<Omit<OrderView, "weekStart"> & { weekStart: string }>;
    };
    // keep accepted orders, replace drafts
    setOrders((prev) => [...prev.filter((o) => o.status === "accepted"), ...created]);
  }

  async function accept(id: number) {
    const res = await fetch(`/api/orders/${id}/accept`, { method: "POST" });
    if (!res.ok && res.status !== 409) return setError("Couldn't accept the order. Try again.");
    setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, status: "accepted" } : o)));
  }

  const totalSaved = orders.reduce((s, o) => s + o.lines.reduce((t, l) => t + l.savedKg, 0), 0);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-4">
        <button
          onClick={generate}
          disabled={busy}
          className="rounded-full bg-ink px-6 py-3 font-display text-lg font-black uppercase tracking-wide text-lime hover:bg-ink/90 disabled:opacity-50"
        >
          {busy ? "Working it out…" : orders.length ? "Work it out again" : "Make next week's order"}
        </button>
        {orders.length > 0 && (
          <p className="font-mono text-sm text-basil">
            {fmtKg(totalSaved)} less than your usual week, before it&apos;s grown or shipped.
          </p>
        )}
      </div>
      {error && <p className="mt-3 text-sm text-tomato">{error}</p>}

      <div className="mt-5 space-y-5">
        {orders.map((o) => (
          <OrderCard key={o.id} order={o} restaurantName={restaurantName} whatsappApi={whatsappApi} onAccept={() => accept(o.id)} />
        ))}
      </div>
    </div>
  );
}

const SEND_ERRORS: Record<string, string> = {
  outside_24h: "WhatsApp only lets the shop write first within 24 h of the distributor's last message. Ask them to send a message, then send again.",
  not_allowed_recipient: "The test number can only write to numbers added in Meta's API Setup. Add this number there.",
  no_number: "No number to send to yet. Save the distributor's WhatsApp number above, or have them write to the shop first.",
  token_expired: "The WhatsApp access token has expired. Make a new one in Meta's API Setup and update WHATSAPP_TOKEN.",
  not_configured: "The shop's WhatsApp number isn't connected yet.",
};

function OrderCard({ order, restaurantName, whatsappApi, onAccept }: { order: OrderView; restaurantName: string; whatsappApi: boolean; onAccept: () => void }) {
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendNote, setSendNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function sendOnWhatsapp() {
    setSending(true);
    setSendNote(null);
    const res = await fetch("/api/whatsapp/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ supplierId: order.supplier.id, text: message }),
    }).catch(() => null);
    setSending(false);
    const data = (await res?.json().catch(() => ({}))) as { to?: string; error?: string };
    if (res?.ok) return setSendNote({ ok: true, text: `Sent to +${data.to} on WhatsApp` });
    setSendNote({ ok: false, text: SEND_ERRORS[data.error ?? ""] ?? "Couldn't send it. Try again." });
  }
  const [phone, setPhone] = useState(order.supplier.phone ?? "");
  const [savedPhone, setSavedPhone] = useState(order.supplier.phone);
  const [phoneNote, setPhoneNote] = useState<string | null>(null);
  const message = orderMessage(order.supplier.name, restaurantName, mondayLabel(order.weekStart), order.lines.map((l) => ({ ...l, unit: l.unit ?? "kg" })));

  async function savePhone() {
    const res = await fetch(`/api/suppliers/${order.supplier.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phone: phone.trim() || null }),
    }).catch(() => null);
    if (!res?.ok) return setPhoneNote("That doesn't look like a phone number. Include the country code, e.g. +34 600 123 456.");
    setSavedPhone(((await res.json()) as { phone: string | null }).phone);
    setPhoneNote("Saved");
  }
  const mail = orderEmail(order.supplier.name, restaurantName, new Date(new Date(order.weekStart).getTime() - 7 * 86_400_000), order.lines);
  const mailto = `mailto:${order.supplier.email}?subject=${encodeURIComponent(mail.subject)}&body=${encodeURIComponent(mail.body)}`;

  function downloadCsv() {
    const blob = new Blob([orderCsv(order.lines)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${order.supplier.name.toLowerCase().replace(/\W+/g, "-")}-order-${order.weekStart.slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function copy() {
    await navigator.clipboard.writeText(`${mail.subject}\n\n${mail.body}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <article className="print-in rounded-[1.5rem] border border-steel-dark/70 bg-white p-5" aria-label={`Order for ${order.supplier.name}`}>
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="font-display text-xl font-extrabold">{order.supplier.name}</h3>
          <p className="font-mono text-xs text-ink-soft">
            for delivery {mondayLabel(order.weekStart)} · {savedPhone ? `WhatsApp ${savedPhone}` : order.supplier.email}
          </p>
        </div>
        {order.status === "accepted" ? (
          <span className="rounded-full bg-basil-soft px-3 py-1 text-sm font-medium text-basil">
            Booked for {mondayLabel(order.weekStart).split(" ")[0]}
          </span>
        ) : (
          <span className="rounded-full bg-steel px-3 py-1 text-sm text-ink-soft">Draft</span>
        )}
      </header>

      <table className="mt-4 w-full text-sm">
        <thead className="text-left text-xs uppercase tracking-wider text-ink-soft">
          <tr>
            <th className="py-2 font-medium">Product</th>
            <th className="py-2 text-right font-medium">Usual / week</th>
            <th className="py-2 text-right font-medium">Order</th>
            <th className="hidden py-2 pl-4 font-medium sm:table-cell">Why</th>
          </tr>
        </thead>
        <tbody>
          {order.lines.map((l) => {
            const unit = l.unit ?? "kg";
            const diff = l.nextKg - l.lastWeekKg;
            return (
              <tr key={l.ingredientId} className="border-t border-dashed border-steel-dark/70 align-top">
                <td className="py-1.5">{l.name}</td>
                <td className="py-1.5 text-right font-mono">{fmtQty(l.lastWeekKg, unit)}</td>
                <td className="py-1.5 text-right font-mono font-semibold">
                  {fmtQty(l.nextKg, unit)}
                  {Math.abs(diff) > 0.05 && (
                    <span className={`ml-1 text-xs font-normal ${diff < 0 ? "text-basil" : "text-tomato"}`}>
                      {diff < 0 ? "−" : "+"}
                      {fmtQty(Math.round(Math.abs(diff) * 10) / 10, unit)}
                    </span>
                  )}
                </td>
                <td className="hidden py-1.5 pl-4 text-xs text-ink-soft sm:table-cell">{(l.reasons ?? []).join(" · ")}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="mt-4 rounded-2xl bg-row p-3 text-sm">
        <details>
          <summary className="cursor-pointer font-medium">See the WhatsApp message</summary>
          <pre className="mt-2 whitespace-pre-wrap font-mono text-xs leading-relaxed text-ink">{message}</pre>
        </details>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label htmlFor={`phone-${order.id}`} className="text-xs text-ink-soft">
            {order.supplier.name}&apos;s WhatsApp
          </label>
          <input
            id={`phone-${order.id}`}
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              setPhoneNote(null);
            }}
            placeholder="+34 600 123 456"
            className="w-44 rounded-full border border-steel-dark bg-white px-3 py-1"
          />
          {phone.trim() !== (savedPhone ?? "") && (
            <button onClick={savePhone} className="rounded-full border border-steel-dark bg-white px-3 py-1 hover:border-ink">
              Save number
            </button>
          )}
          {phoneNote && <span className={`text-xs ${phoneNote === "Saved" ? "text-basil" : "text-tomato"}`}>{phoneNote}</span>}
        </div>
      </div>

      <details className="mt-4 rounded-2xl bg-row p-3 text-sm">
        <summary className="cursor-pointer font-medium">Email to {order.supplier.name}</summary>
        <p className="mt-2 font-medium">{mail.subject}</p>
        <pre className="mt-2 whitespace-pre-wrap font-mono text-xs leading-relaxed text-ink">{mail.body}</pre>
      </details>

      <div className="mt-4 flex flex-wrap gap-2 text-sm">
        {whatsappApi ? (
          <button
            onClick={sendOnWhatsapp}
            disabled={sending}
            className="rounded-full bg-[#25D366] px-5 py-2 font-semibold text-ink hover:brightness-95 disabled:opacity-60"
          >
            {sending ? "Sending…" : "Send on WhatsApp"}
          </button>
        ) : null}
        <a
          href={whatsappLink(savedPhone, message)}
          target="_blank"
          rel="noopener noreferrer"
          className={whatsappApi ? "rounded-full border border-steel-dark bg-white px-3 py-1.5 hover:border-ink" : "rounded-full bg-[#25D366] px-4 py-1.5 font-semibold text-ink hover:brightness-95"}
        >
          {whatsappApi ? "Open in WhatsApp" : `Send on WhatsApp${savedPhone ? "" : " (pick chat)"}`}
        </a>
        <button onClick={copy} className="rounded-full border border-steel-dark bg-white px-3 py-1.5 hover:border-ink">
          {copied ? "Copied" : "Copy email"}
        </button>
        <a href={mailto} className="rounded-full border border-steel-dark bg-white px-3 py-1.5 hover:border-ink">
          Open in mail app
        </a>
        <button onClick={downloadCsv} className="rounded-full border border-steel-dark bg-white px-3 py-1.5 hover:border-ink">
          Download CSV
        </button>
        {sendNote && <p className={`w-full text-xs ${sendNote.ok ? "text-basil" : "text-tomato"}`}>{sendNote.text}</p>}
        {order.status === "draft" && (
          <button onClick={onAccept} className="ml-auto rounded-full bg-lime px-5 py-2 font-semibold text-ink hover:brightness-95">
            Accept order
          </button>
        )}
      </div>
    </article>
  );
}
