"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { fmtQty } from "@/domain/forecast";

type Line = { date: string; name: string; kg: number; unit: "kg" | "L"; isNew: boolean };
type Message = {
  id: number;
  direction: "in" | "out";
  phone: string;
  supplierId: number | null;
  body: string;
  at: string;
  lines: Line[];
  status: "reading" | "pending" | "nothing" | "failed" | "saved" | "dismissed" | "sent";
};

const POLL_MS = 4000;
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: "Europe/Madrid", weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

/** The suppliers' chat with the shop's Telegram bot, live. Orders read from it are saved in one tap. */
export function WhatsappChat({ suppliers }: { suppliers: Array<{ id: number; name: string }> }) {
  const router = useRouter();
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [configured, setConfigured] = useState(true);
  const listRef = useRef<HTMLOListElement>(null);
  const count = messages?.length ?? 0;

  // like a chat app: show the newest message when one arrives
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count]);

  const load = useCallback(async () => {
    const res = await fetch("/api/whatsapp/messages", { cache: "no-store" }).catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { messages: Message[]; configured: boolean };
    setMessages(data.messages);
    setConfigured(data.configured);
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);

  if (messages === null) return null;
  if (!configured && messages.length === 0) {
    return (
      <p className="mb-4 rounded-2xl bg-row px-4 py-3 text-sm text-ink-soft">
        <a href="/telegram" className="font-semibold text-ink underline underline-offset-2">Connect Telegram</a> and your suppliers&apos; messages appear here, with the orders already read.
      </p>
    );
  }

  return (
    <section aria-label="Telegram with your suppliers" className="rounded-[1.75rem] bg-white p-5 shadow-sm">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-display text-lg font-extrabold">
          <span aria-hidden className="mr-2 inline-block size-2.5 rounded-full bg-[#2AABEE] align-middle" />
          Telegram
        </h3>
        <span className="text-xs text-ink-soft">live · orders in messages are read for you</span>
      </div>
      {messages.length === 0 ? (
        <p className="mt-3 text-sm text-ink-soft">No messages yet. When a supplier writes to your bot, it shows up here.</p>
      ) : (
        <ol ref={listRef} className="mt-4 max-h-[28rem] space-y-3 overflow-y-auto pr-1">
          {messages.map((m) => (
            <Bubble key={m.id} m={m} suppliers={suppliers} onChange={async () => {
              await load();
              router.refresh();
            }} />
          ))}
        </ol>
      )}
    </section>
  );
}

function Bubble({ m, suppliers, onChange }: { m: Message; suppliers: Array<{ id: number; name: string }>; onChange: () => Promise<void> }) {
  const [supplierId, setSupplierId] = useState<number>(m.supplierId ?? suppliers[0]?.id ?? 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const out = m.direction === "out";

  async function act(body: object) {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/whatsapp/messages/${m.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return setError("Couldn't do that. Try again.");
    await onChange();
  }

  return (
    <li className={`flex ${out ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[34rem] rounded-2xl px-4 py-2.5 text-sm ${out ? "rounded-br-sm bg-lime-soft" : "rounded-bl-sm bg-row"}`}>
        <p className="whitespace-pre-wrap">{m.body}</p>
        <p className="mt-1 text-right font-mono text-[11px] text-ink-soft">
          {out ? "you" : (suppliers.find((s) => s.id === m.supplierId)?.name ?? (m.phone.startsWith("tg:") ? "Telegram" : `+${m.phone}`))} · {when(m.at)}
          {out && " ✓"}
        </p>

        {m.status === "reading" && <p className="mt-2 text-xs font-medium text-ink-soft">Reading the order…</p>}
        {m.status === "failed" && (
          <p className="mt-2 text-xs text-tomato">
            Couldn&apos;t read it just now.{" "}
            <button disabled={busy} onClick={() => act({ action: "retry" })} className="font-semibold underline">
              Read again
            </button>
          </p>
        )}
        {(m.status === "pending" || m.status === "saved") && m.lines.length > 0 && (
          <div className="mt-3 rounded-xl bg-white px-3 py-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-basil">
              {m.status === "saved" ? "Saved to past orders" : "Order found"}
            </p>
            <ul className="mt-1 space-y-0.5 font-mono text-xs">
              {m.lines.map((l, i) => (
                <li key={i} className="flex justify-between gap-4">
                  <span>
                    {l.name}
                    {l.isNew && <span className="ml-1 rounded bg-lime px-1 text-[10px] font-semibold text-white">new</span>}
                  </span>
                  <span>
                    {fmtQty(l.kg, l.unit)} · {day(l.date)}
                  </span>
                </li>
              ))}
            </ul>
            {m.status === "pending" && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <select
                  aria-label="Distributor"
                  value={supplierId}
                  onChange={(e) => setSupplierId(Number(e.target.value))}
                  className="rounded-full border border-steel-dark bg-row px-3 py-1 text-xs"
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <button
                  disabled={busy}
                  onClick={() => act({ action: "save", supplierId })}
                  className="rounded-full bg-ink px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
                >
                  Save to past orders
                </button>
                <button disabled={busy} onClick={() => act({ action: "dismiss" })} className="text-xs text-ink-soft underline">
                  Not an order
                </button>
              </div>
            )}
          </div>
        )}
        {error && <p className="mt-1 text-xs text-tomato">{error}</p>}
      </div>
    </li>
  );
}
