"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { fmtAmount, fmtEur, parseAmount } from "@/domain/format";
import { LiveOverlay, type Flash } from "./LiveOverlay";

type CatalogItem = { id: number; name: string; pricePerKg: number; unit?: string };
const unitOf = (catalog: CatalogItem[], id: number | null | "") => catalog.find((c) => c.id === id)?.unit ?? "kg";
type Item = {
  logId: number;
  label: string;
  kg: number;
  cost: number;
  confidence: number | null;
  ingredientId: number | null;
  needsReview: boolean;
  source: "camera" | "hand";
  thumb?: string;
  at: number;
};

const MOTION_THRESHOLD = 12; // mean abs luma diff (0–255) between 64×48 samples
const STILL_MS = 2000;
const COOLDOWN_MS = 5000;

function grab(video: HTMLVideoElement | HTMLImageElement, width: number, quality: number) {
  const w0 = video instanceof HTMLVideoElement ? video.videoWidth : video.naturalWidth;
  const h0 = video instanceof HTMLVideoElement ? video.videoHeight : video.naturalHeight;
  const scale = Math.min(1, width / w0);
  const c = document.createElement("canvas");
  c.width = Math.round(w0 * scale);
  c.height = Math.round(h0 * scale);
  c.getContext("2d")!.drawImage(video, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", quality);
}

export function BinCamera({ catalog, startTotal }: { catalog: CatalogItem[]; startTotal: number }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [camError, setCamError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [auto, setAuto] = useState(false);
  const [motion, setMotion] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [total, setTotal] = useState(startTotal);
  const [notice, setNotice] = useState<{ tone: "warn" | "info"; text: string } | null>(null);
  const [visionDown, setVisionDown] = useState(false);
  const [flash, setFlash] = useState<Flash | null>(null);
  const busyRef = useRef(false);
  const router = useRouter();

  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;
    const md = navigator.mediaDevices;
    (md
      ? md.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "environment" }, audio: false })
      : Promise.reject(new Error("no camera api"))
    )
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        setCamError(null); // the page can be kept alive between visits; drop a stale "camera not available"
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          videoRef.current.onloadedmetadata = () => setReady(true);
        }
      })
      .catch(() => setCamError("Camera not available. Allow camera access, or use a photo or log by hand."));
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const send = useCallback(
    async (image: string, thumb: string) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setNotice(null);
      try {
        const res = await fetch("/api/detect", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ image, thumbnail: thumb }),
        });
        if (res.status === 503) {
          setVisionDown(true);
          setNotice({ tone: "warn", text: "The camera AI isn't reachable right now. Log this throw by hand below." });
          return;
        }
        if (res.status === 401) {
          router.push("/login?next=/bin");
          return;
        }
        if (!res.ok) throw new Error(String(res.status));
        setVisionDown(false);
        const { items: found } = (await res.json()) as { items: Omit<Item, "source" | "at">[] };
        if (!found.length) {
          setNotice({ tone: "info", text: "No food spotted in that shot. Hold it over the bin and try again." });
          return;
        }
        const now = Date.now();
        setFlash({
          text: `${found.map((f) => `${f.label} ${fmtAmount(f.kg, unitOf(catalog, f.ingredientId))}`).join(" + ")} · −${fmtEur(found.reduce((s, f) => s + f.cost, 0))}`,
          at: now,
        });
        setItems((prev) => [...found.map((f) => ({ ...f, source: "camera" as const, thumb, at: now })), ...prev]);
        setTotal((t) => t + found.reduce((s, f) => s + f.cost, 0));
      } catch {
        setNotice({ tone: "warn", text: "Couldn't log that throw. Check the connection and try again." });
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [router, catalog],
  );

  const capture = useCallback(() => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    void send(grab(v, 768, 0.82), grab(v, 320, 0.6));
  }, [send]);

  // motion-triggered capture: wait for movement, then 2s of stillness, then shoot
  useEffect(() => {
    if (!auto || !ready) return;
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 48;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    let prev: Uint8ClampedArray | null = null;
    let sawMotion = false;
    let lastMotion = 0;
    let lastShot = 0;
    const t = setInterval(() => {
      const v = videoRef.current;
      if (!v || !v.videoWidth) return;
      ctx.drawImage(v, 0, 0, 64, 48);
      const px = ctx.getImageData(0, 0, 64, 48).data;
      if (prev) {
        let diff = 0;
        for (let i = 0; i < px.length; i += 4) diff += Math.abs(px[i + 1] - prev[i + 1]);
        const mean = diff / (px.length / 4);
        const now = Date.now();
        if (mean > MOTION_THRESHOLD) {
          sawMotion = true;
          lastMotion = now;
          setMotion(true);
        } else if (sawMotion && now - lastMotion >= STILL_MS && now - lastShot >= COOLDOWN_MS && !busyRef.current) {
          sawMotion = false;
          lastShot = now;
          setMotion(false);
          capture();
        }
      }
      prev = new Uint8ClampedArray(px);
    }, 400);
    return () => clearInterval(t);
  }, [auto, ready, capture]);

  function onPhoto(file: File) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      void send(grab(img, 768, 0.82), grab(img, 320, 0.6));
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }

  function update(logId: number, patch: Partial<Item>, costDelta = 0) {
    setItems((prev) => prev.map((i) => (i.logId === logId ? { ...i, ...patch } : i)));
    if (costDelta) setTotal((t) => t + costDelta);
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_380px]">
      <section aria-label="Bin camera">
        <div className="relative aspect-video overflow-hidden rounded-[2rem] bg-ink">
          <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover" />
          <LiveOverlay videoRef={videoRef} ready={ready} flash={flash} />
          {camError && <p className="absolute inset-0 grid place-items-center p-8 text-center text-white/80">{camError}</p>}
          <div className="absolute left-3 top-3 flex gap-2 font-mono text-[11px] uppercase tracking-wider">
            <span className="rounded-full bg-black/60 px-3 py-1 text-white">{ready ? "● live · v5 yolo" : "camera off"}</span>
            {auto && (
              <span className={`rounded-full px-3 py-1 ${motion ? "bg-tomato text-white" : "bg-black/60 text-white/80"}`}>
                {motion ? "movement…" : "watching bin"}
              </span>
            )}
          </div>
          {busy && (
            <div className="absolute inset-x-0 bottom-0 bg-black/70 px-4 py-2 font-mono text-sm text-white">Reading the throw…</div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            onClick={capture}
            disabled={!ready || busy}
            className="rounded-full bg-lime px-7 py-3 font-display text-xl font-black uppercase tracking-wide text-ink shadow hover:brightness-95 disabled:opacity-50"
          >
            Log throw
          </button>
          <label className="flex cursor-pointer items-center gap-2 rounded-full border border-steel-dark bg-white px-4 py-3 text-sm">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} disabled={!ready} className="accent-basil" />
            Log automatically when something goes in
          </label>
          <label className="cursor-pointer text-sm text-ink-soft underline underline-offset-4 hover:text-ink">
            Use a photo instead
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => e.target.files?.[0] && onPhoto(e.target.files[0])} />
          </label>
        </div>

        {notice && (
          <p
            role="status"
            className={`mt-4 rounded-2xl px-4 py-3 text-sm ${notice.tone === "warn" ? "bg-tomato-soft text-tomato" : "bg-white/70 text-ink"}`}
          >
            {notice.text}
          </p>
        )}

        <ManualLog
          catalog={catalog}
          highlight={visionDown}
          onLogged={(it) => {
            setItems((prev) => [it, ...prev]);
            setTotal((t) => t + it.cost);
          }}
        />
      </section>

      <aside className="space-y-6">
        <div className="ticket rounded-t-md px-5 pt-4">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink-soft">Thrown away this week</p>
          <p key={total.toFixed(2)} className="bump font-display text-6xl font-extrabold text-tomato tabular-nums">
            {fmtEur(total)}
          </p>
        </div>

        <section className="ticket rounded-t-md px-5 pt-4 font-mono text-sm" aria-label="This session">
          <h2 className="font-display text-lg font-bold uppercase tracking-wide">This shift</h2>
          <div className="ticket-rule mt-2" />
          {items.length === 0 ? (
            <p className="py-6 text-center text-ink-soft">Hold the food over the bin and press Log throw.</p>
          ) : (
            <ul>
              {items.map((it) => (
                <li key={it.logId} className="print-in border-b border-dashed border-steel-dark/70 py-2 last:border-0">
                  <div className="flex items-start gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element -- local data: URL thumbnail, nothing to optimize */}
                    {it.thumb && <img src={it.thumb} alt="" className="h-10 w-14 rounded object-cover" />}
                    <span className="flex-1 leading-5">
                      {it.label} <span className="text-ink-soft">· {fmtAmount(it.kg, unitOf(catalog, it.ingredientId))}</span>
                      <br />
                      <span className="text-[10px] uppercase tracking-wider text-ink-soft">
                        {it.source === "hand" ? "by hand" : `camera ${Math.round((it.confidence ?? 0) * 100)}%`}
                      </span>
                    </span>
                    <span className={`font-semibold ${it.cost > 0 ? "text-tomato" : "text-ink-soft"}`}>
                      {it.cost > 0 ? `−${fmtEur(it.cost)}` : "—"}
                    </span>
                  </div>
                  {it.needsReview && <ConfirmCard item={it} catalog={catalog} onDone={update} onRemoved={(id, cost) => {
                    setItems((prev) => prev.filter((p) => p.logId !== id));
                    setTotal((t) => t - cost);
                  }} />}
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
    </div>
  );
}

function ConfirmCard({
  item,
  catalog,
  onDone,
  onRemoved,
}: {
  item: Item;
  catalog: CatalogItem[];
  onDone: (logId: number, patch: Partial<Item>, costDelta?: number) => void;
  onRemoved: (logId: number, cost: number) => void;
}) {
  const [ingredientId, setIngredientId] = useState<number | "">(item.ingredientId ?? "");
  const [kg, setKg] = useState(item.kg < 1 && unitOf(catalog, item.ingredientId) === "kg" ? `${Math.round(item.kg * 1000)} g` : String(item.kg));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const kgNum = parseAmount(kg);
    if (!ingredientId || !(kgNum > 0)) return setError("Pick the ingredient and an amount, like 350 g or 0.4 kg.");
    setSaving(true);
    const res = await fetch(`/api/waste/${item.logId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ingredientId, kg: kgNum }),
    });
    setSaving(false);
    if (!res.ok) return setError("Couldn't save the fix. Try again.");
    const { cost } = (await res.json()) as { cost: number };
    const name = catalog.find((c) => c.id === ingredientId)?.name ?? item.label;
    onDone(item.logId, { label: name, kg: kgNum, cost, ingredientId, needsReview: false }, cost - item.cost);
  }

  async function remove() {
    setSaving(true);
    const res = await fetch(`/api/waste/${item.logId}`, { method: "DELETE" });
    setSaving(false);
    if (!res.ok) return setError("Couldn't remove it. Try again.");
    onRemoved(item.logId, item.cost);
  }

  return (
    <div className="mt-2 rounded-2xl bg-lime-soft p-3 font-sans text-xs">
      <p className="font-medium text-ink">Check this one — the camera wasn&apos;t sure.</p>
      <div className="mt-2 flex gap-2">
        <select
          aria-label="Ingredient"
          value={ingredientId}
          onChange={(e) => setIngredientId(e.target.value ? Number(e.target.value) : "")}
          className="flex-1 rounded-full border border-steel-dark bg-white px-3 py-1"
        >
          <option value="">Not in catalog…</option>
          {catalog.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <input
          aria-label="Amount (g, kg or L)"
          value={kg}
          onChange={(e) => setKg(e.target.value)}
          className="w-24 rounded-full border border-steel-dark bg-white px-3 py-1"
        />
      </div>
      {error && <p className="mt-1 text-tomato">{error}</p>}
      <div className="mt-2 flex gap-2">
        <button disabled={saving} onClick={save} className="rounded-full bg-ink px-3 py-1 font-medium text-white disabled:opacity-50">
          Save
        </button>
        <button disabled={saving} onClick={remove} className="rounded px-3 py-1 text-ink-soft underline underline-offset-2">
          Not food — remove
        </button>
      </div>
    </div>
  );
}

function ManualLog({
  catalog,
  highlight,
  onLogged,
}: {
  catalog: CatalogItem[];
  highlight: boolean;
  onLogged: (it: Item) => void;
}) {
  const [ingredientId, setIngredientId] = useState<number | "">("");
  const [kg, setKg] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const selectRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    if (highlight) selectRef.current?.focus();
  }, [highlight]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const kgNum = parseAmount(kg);
    if (!ingredientId || !(kgNum > 0)) return setError("Pick the ingredient and an amount, like 350 g or 0.4 kg.");
    setSaving(true);
    const res = await fetch("/api/waste", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ingredientId, kg: kgNum }),
    });
    setSaving(false);
    if (!res.ok) return setError("Couldn't log it. Try again.");
    const { id, cost } = (await res.json()) as { id: number; cost: number };
    const name = catalog.find((c) => c.id === ingredientId)?.name ?? "Item";
    onLogged({ logId: id, label: name, kg: kgNum, cost, confidence: null, ingredientId, needsReview: false, source: "hand", at: Date.now() });
    setKg("");
    setError(null);
  }

  return (
    <form
      onSubmit={submit}
      className={`mt-6 rounded-[1.75rem] border p-5 ${highlight ? "border-tomato bg-tomato-soft/40" : "border-transparent bg-white shadow-sm"}`}
    >
      <h2 className="font-display text-lg font-bold uppercase tracking-wide">Log by hand</h2>
      <div className="mt-2 flex flex-wrap gap-2">
        <select
          ref={selectRef}
          aria-label="Ingredient"
          value={ingredientId}
          onChange={(e) => setIngredientId(e.target.value ? Number(e.target.value) : "")}
          className="min-w-40 flex-1 rounded-full border border-steel-dark bg-row px-4 py-2"
        >
          <option value="">Ingredient…</option>
          {catalog.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <input
          aria-label="Amount (g, kg or L)"
          placeholder={unitOf(catalog, ingredientId) === "L" ? "0.3 L" : "350 g"}
          value={kg}
          onChange={(e) => setKg(e.target.value)}
          inputMode="text"
          className="w-24 rounded-full border border-steel-dark bg-row px-4 py-2"
        />
        <button disabled={saving} className="rounded-full bg-ink px-4 py-2 font-medium text-white disabled:opacity-50">
          Log it
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-tomato">{error}</p>}
    </form>
  );
}
