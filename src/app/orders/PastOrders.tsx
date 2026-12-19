"use client";

import { ComingSoon } from "@/components/ComingSoon";
import { MakroMark } from "@/components/MakroMark";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { PastOrder } from "@/db/queries";
import type { ImportLine } from "@/server/imports";
import { fmtQty } from "@/domain/forecast";

const SOURCE: Record<PastOrder["source"], string> = {
  seed: "Invoice",
  manual: "Typed in",
  order: "Ordered here",
  import: "Imported",
};

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { timeZone: "Europe/Madrid", weekday: "short", day: "numeric", month: "short" });

/** Phone photos are often over the upload limit: send a 1600 px JPEG instead. */
async function photoDataUrl(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85);
}

const fileDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

export function PastOrders({ suppliers, past }: { suppliers: Array<{ id: number; name: string }>; past: PastOrder[] }) {
  const router = useRouter();
  const [showAll, setShowAll] = useState(false);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"chat" | "ticket">("chat");
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id ?? 0);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [lines, setLines] = useState<ImportLine[] | null>(null);
  const [busy, setBusy] = useState<"read" | "save" | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function chatFile(f: File | undefined) {
    if (f) setText(await f.text());
  }

  async function read() {
    setNote(null);
    setLines(null);
    let body: { text: string } | { file: string };
    if (mode === "chat") {
      if (text.trim().length < 10) return setNote({ ok: false, text: "Add the chat first: upload the exported .txt or paste the messages." });
      body = { text };
    } else {
      if (!file) return setNote({ ok: false, text: "Choose a photo or PDF of the ticket first." });
      if (file.type === "application/pdf" && file.size > 3_000_000) return setNote({ ok: false, text: "That PDF is over 3 MB. Take a photo of the ticket instead." });
      body = { file: file.type.startsWith("image/") ? await photoDataUrl(file) : await fileDataUrl(file) };
    }
    setBusy("read");
    const res = await fetch("/api/imports/read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setBusy(null);
    if (!res?.ok) {
      const why =
        res?.status === 401 ? "Log in with the kitchen passcode first." : res?.status === 503 ? "The AI reader isn't reachable right now. Try again in a minute." : "Couldn't read that. Check it's the chat or the ticket and try again.";
      return setNote({ ok: false, text: why });
    }
    const got = ((await res.json()) as { lines: ImportLine[] }).lines;
    if (!got.length) return setNote({ ok: false, text: "No orders found in that. Is it the chat with your distributor?" });
    setLines(got);
  }

  async function save() {
    if (!lines?.length) return;
    setBusy("save");
    const res = await fetch("/api/imports", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ supplierId, lines }),
    }).catch(() => null);
    setBusy(null);
    if (!res?.ok) return setNote({ ok: false, text: "Couldn't save the orders. Try again." });
    const { saved, added } = (await res.json()) as { saved: number; added: string[] };
    setNote({ ok: true, text: `Saved ${saved} order line${saved === 1 ? "" : "s"}.${added.length ? ` New products: ${added.join(", ")}.` : ""} The prediction below is updated.` });
    setLines(null);
    setText("");
    setFile(null);
    setOpen(false);
    router.refresh();
  }

  const shown = showAll ? past : past.slice(0, 3);

  return (
    <section aria-labelledby="past-h" className="rounded-[1.75rem] bg-white p-5 shadow-sm">
      <h2 id="past-h" className="font-display text-lg font-extrabold">Past orders</h2>
      <p className="mt-0.5 text-sm text-ink-soft">Last 4 weeks. Add more from an exported chat or a Metro / Makro ticket.</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="rounded-full border border-ink px-4 py-2 text-sm font-semibold hover:bg-ink hover:text-white"
        >
          {open ? "Close import" : "Import past orders"}
        </button>
      </div>
      <ComingSoon
        className="mt-4"
        icon={<MakroMark />}
        title="Read Metro orders automatically"
        text="Link your Metro / Makro account and every order lands here by itself. For now, snap the ticket under Import."
      />
      {note && <p className={`mt-3 text-sm ${note.ok ? "text-basil" : "text-tomato"}`}>{note.text}</p>}

      {open && (
        <div className="mt-4 rounded-2xl bg-row p-4">
          <div className="flex flex-wrap items-end gap-4">
            <label className="text-sm">
              <span className="block text-xs uppercase tracking-wider text-ink-soft">Distributor</span>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(Number(e.target.value))}
                className="mt-1 rounded-full border border-steel-dark bg-white px-3 py-2"
              >
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <div role="tablist" aria-label="What are you importing?" className="flex rounded-full bg-steel p-1 text-sm">
              {(["chat", "ticket"] as const).map((m) => (
                <button
                  key={m}
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => {
                    setMode(m);
                    setLines(null);
                  }}
                  className="rounded-full px-4 py-1.5 aria-selected:bg-white aria-selected:font-semibold aria-selected:shadow-sm"
                >
                  {m === "chat" ? "WhatsApp chat" : "Makro ticket"}
                </button>
              ))}
            </div>
          </div>

          {mode === "chat" ? (
            <div className="mt-4 space-y-3 text-sm">
              <p className="text-ink-soft">
                In WhatsApp open the chat with your distributor → ⋮ (or the contact name on iPhone) → <b>Export chat</b> →{" "}
                <b>Without media</b>. Upload the .txt here (iPhone sends a .zip: open it and pick <code>_chat.txt</code>), or paste the
                messages below.
              </p>
              <input type="file" accept=".txt,text/plain" onChange={(e) => chatFile(e.target.files?.[0])} className="block text-sm" />
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={5}
                placeholder="07/12/2026, 09:03 - Verde Smoothie Bar: Lunes: 3 cajas plátanos, 18 L leche de avena…"
                className="w-full rounded-2xl border border-steel-dark bg-white p-3 font-mono text-xs"
              />
            </div>
          ) : (
            <div className="mt-4 space-y-3 text-sm">
              <p className="text-ink-soft">Take a photo of the Makro ticket or upload the invoice PDF from your Makro account.</p>
              <input
                type="file"
                accept="image/*,application/pdf"
                capture="environment"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="block text-sm"
              />
            </div>
          )}

          <button
            onClick={read}
            disabled={busy !== null}
            className="mt-4 rounded-full bg-lime px-5 py-2 font-semibold text-white hover:brightness-110 disabled:opacity-50"
          >
            {busy === "read" ? "Reading…" : "Read orders"}
          </button>

          {lines && (
            <div className="mt-5">
              <p className="text-sm font-medium">Check what was read, remove anything wrong, then save.</p>
              <table className="mt-2 w-full text-sm">
                <thead className="text-left text-xs font-medium text-ink-soft">
                  <tr>
                    <th className="py-1.5 font-medium">Date</th>
                    <th className="py-1.5 font-medium">Product</th>
                    <th className="py-1.5 text-right font-medium">Amount</th>
                    <th className="py-1.5" />
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={i} className="border-t border-dashed border-steel-dark/70">
                      <td className="py-1.5 font-mono text-xs">{day(`${l.date}T12:00:00Z`)}</td>
                      <td className="py-1.5">
                        {l.name}
                        {l.isNew && <span className="ml-2 rounded-full bg-lime-soft px-2 py-0.5 text-xs text-basil">new product</span>}
                      </td>
                      <td className="py-1.5 text-right font-mono">{fmtQty(l.kg, l.unit)}</td>
                      <td className="py-1.5 text-right">
                        <button
                          onClick={() => setLines((ls) => ls!.filter((_, j) => j !== i))}
                          aria-label={`Remove ${l.name} on ${l.date}`}
                          className="rounded-full px-2 text-ink-soft hover:bg-tomato-soft hover:text-tomato"
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button
                onClick={save}
                disabled={busy !== null || !lines.length}
                className="mt-4 rounded-full bg-ink px-5 py-2 font-semibold text-white hover:bg-ink/90 disabled:opacity-50"
              >
                {busy === "save" ? "Saving…" : `Save ${lines.length} line${lines.length === 1 ? "" : "s"}`}
              </button>
            </div>
          )}
        </div>
      )}

      <ul className="mt-4 space-y-2">
        {shown.map((p) => (
          <li key={`${p.deliveredAt}-${p.supplier}-${p.source}`} className="rounded-2xl bg-row px-4 py-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-medium">{p.supplier}</span>
              <span className="font-mono text-xs text-ink-soft">
                {day(p.deliveredAt)} · {SOURCE[p.source]}
              </span>
            </div>
            <p className="mt-1 text-sm text-ink-soft">{p.lines.map((l) => `${l.name} ${fmtQty(l.kg, l.unit)}`).join(" · ")}</p>
          </li>
        ))}
      </ul>
      {past.length > 3 && (
        <button onClick={() => setShowAll((s) => !s)} className="mt-3 text-sm font-medium underline underline-offset-4">
          {showAll ? "Show fewer" : `Show all ${past.length} deliveries`}
        </button>
      )}
      {!past.length && <p className="mt-4 text-sm text-ink-soft">No deliveries in the last 4 weeks yet. Import your past orders to start.</p>}
    </section>
  );
}
