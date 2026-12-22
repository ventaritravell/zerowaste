"use client";

import { FoodIcon } from "@/components/FoodIcon";
import { useCallback, useEffect, useRef, useState } from "react";
import { fmtAmount, fmtEur, fmtKg, parseAmount } from "@/domain/format";
import { co2eOf } from "@/domain/metrics";
import { pieceKg } from "@/vision/unitWeights";
import { isScrap } from "@/vision/match";
import { LiveOverlay, type LoggedThrow } from "./LiveOverlay";
import { RecBadge, RoboReadout, Viewfinder, type Readout } from "./CameraHud";
import { pcCode, phoneUrl, receivePhone, type LinkState } from "./phoneLink";

type Source = "this" | "phone";
const SOURCE_KEY = "zwk-camera-source";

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
  spoiled?: boolean;
  source: "camera" | "hand";
  thumb?: string;
  at: number;
};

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

const READOUT_MS = 7000;
const boxLabel = (iso: string | undefined) =>
  iso ? `${new Date(iso).toLocaleDateString("en-GB", { timeZone: "Europe/Madrid", weekday: "short", day: "numeric", month: "short" })} box` : "Not matched";

export function BinCamera({ catalog, startTotal, startKg = 0, oldestBox = {} }: { catalog: CatalogItem[]; startTotal: number; startKg?: number; oldestBox?: Record<number, string> }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [camError, setCamError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  // on from the start: food that goes in the bin is logged without pressing anything
  const [auto, setAuto] = useState(true);
  const [items, setItems] = useState<Item[]>([]);
  const [total, setTotal] = useState(startTotal);
  const [totalKg, setTotalKg] = useState(startKg);
  const [notice, setNotice] = useState<{ tone: "warn" | "info"; text: string } | null>(null);
  const [visionDown, setVisionDown] = useState(false);
  const [recSince, setRecSince] = useState<number | null>(null);
  const [readouts, setReadouts] = useState<Readout[]>([]);
  const busyRef = useRef(false);

  const streamRef = useRef<MediaStream | null>(null);
  const [asking, setAsking] = useState(false);
  // which camera feeds the page: this device's, or a phone's sent over Wi-Fi
  const [source, setSource] = useState<Source | null>(null);
  const [link, setLink] = useState<LinkState | null>(null);
  const [qr, setQr] = useState<{ url: string; svg: string } | null>(null);
  const linkRef = useRef<ReturnType<typeof receivePhone> | null>(null);

  // Asks the browser for the camera. Runs once on load, and again from the "Turn on camera" button:
  // a click counts as a user gesture, so browsers that skipped or quietly blocked the first ask show it again.
  const startCamera = useCallback(async () => {
    const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    if (!md?.getUserMedia) {
      setCamError(
        window.isSecureContext
          ? "This browser can't open the camera. Open the page in Chrome, Edge or Safari."
          : "The camera only works on a secure (https) address. Open the page from its https link.",
      );
      return;
    }
    setAsking(true);
    try {
      let s: MediaStream;
      try {
        s = await md.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "environment" }, audio: false });
      } catch (e) {
        // some webcams refuse the size hints; any camera will do
        if ((e as DOMException)?.name !== "OverconstrainedError") throw e;
        s = await md.getUserMedia({ video: true, audio: false });
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = s;
      setCamError(null);
      if (videoRef.current) {
        videoRef.current.srcObject = s;
        videoRef.current.onloadedmetadata = () => {
          setReady(true);
          setRecSince((t) => t ?? Date.now());
        };
      }
    } catch (e) {
      const name = (e as DOMException)?.name;
      setCamError(
        name === "NotAllowedError" || name === "SecurityError"
          ? "The browser is blocking the camera. Click the camera or lock icon next to the web address, set Camera to Allow, then tap Turn on camera."
          : name === "NotFoundError" || name === "OverconstrainedError"
            ? "No camera was found on this device. Plug one in, or upload a photo below."
            : name === "NotReadableError" || name === "AbortError"
              ? "Another app is using the camera. Close it (Zoom, Teams, another tab), then tap Turn on camera."
              : "The camera didn't start. Tap Turn on camera to try again, or upload a photo below.",
      );
    } finally {
      setAsking(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setSource(localStorage.getItem(SOURCE_KEY) === "phone" ? "phone" : "this"), 0);
    return () => clearTimeout(t);
  }, []);

  const pickSource = (s: Source) => {
    localStorage.setItem(SOURCE_KEY, s);
    setReady(false);
    setSource(s);
  };

  useEffect(() => {
    if (source === "this") {
      const t = setTimeout(() => void startCamera(), 0);
      return () => {
        clearTimeout(t);
        streamRef.current?.getTracks().forEach((tr) => tr.stop());
        streamRef.current = null;
      };
    }
    if (source !== "phone") return;
    // the phone's camera: show a QR to pair, then play whatever the phone sends
    const code = pcCode();
    const url = phoneUrl(code);
    let gone = false;
    void import("qrcode").then((QR) =>
      QR.toString(url, { type: "svg", margin: 1, color: { dark: "#0b0d12", light: "#ffffff" } }).then((svg) => !gone && setQr({ url, svg })),
    );
    const l = receivePhone(code, {
      state: (s) => {
        setLink(s);
        if (s === "lost") setReady(false);
      },
      stream: (s) => {
        const v = videoRef.current;
        if (!v) return;
        v.srcObject = s;
        v.onloadedmetadata = () => {
          setCamError(null);
          setReady(true);
          setRecSince((t) => t ?? Date.now());
        };
      },
    });
    linkRef.current = l;
    const v = videoRef.current;
    return () => {
      gone = true;
      l.close();
      linkRef.current = null;
      setLink(null);
      if (v) v.srcObject = null;
    };
  }, [source, startCamera]);

  const send = useCallback(
    async (image: string, thumb: string, seen?: LoggedThrow["seen"]) => {
      // a throw the live view saw is never dropped; only photos wait for the one before
      if (!seen) {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
      }
      setNotice(null);
      try {
        const res = await fetch("/api/detect", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ image, thumbnail: thumb, seen }),
        });
        if (res.status === 503) {
          setVisionDown(true);
          setNotice({ tone: "warn", text: "The camera AI isn't reachable right now. Log this throw by hand below." });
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
        // typed out in robot letters over the picture: name, weight, which delivery box, price
        const fresh = found.slice(0, 2).map((f) => ({
          key: `${f.logId}-${now}`,
          lines: [
            ["ITEM", f.label],
            ["WEIGHT", fmtAmount(f.kg, unitOf(catalog, f.ingredientId))],
            ["BATCH", f.ingredientId !== null ? boxLabel(oldestBox[f.ingredientId]) : "Not matched"],
            ["CO2E", `≈ ${fmtKg(co2eOf(f.kg))}`],
            ["PRICE", f.cost > 0 ? `−${fmtEur(f.cost)}` : "—"],
          ] as Readout["lines"],
        }));
        setReadouts(fresh);
        // tell whoever is throwing, on the phone, that it was caught
        linkRef.current?.send({ type: "logged", items: found.map((f) => ({ label: f.label, kg: f.kg, spoiled: f.spoiled })) });
        setTimeout(() => setReadouts((r) => (r === fresh ? [] : r)), READOUT_MS);
        setItems((prev) => [...found.map((f) => ({ ...f, source: "camera" as const, thumb, at: now })), ...prev]);
        setTotal((t) => t + found.reduce((s, f) => s + f.cost, 0));
        setTotalKg((t) => t + found.filter((f) => !isScrap(f.label)).reduce((s, f) => s + f.kg, 0));
      } catch {
        setNotice({ tone: "warn", text: "Couldn't log that throw. Check the connection and try again." });
      } finally {
        if (!seen) {
          busyRef.current = false;
          setBusy(false);
        }
      }
    },
    [catalog, oldestBox],
  );

  const capture = useCallback(() => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    void send(grab(v, 768, 0.82), grab(v, 320, 0.6));
  }, [send]);

  // food the live view followed into the bin
  const onThrow = useCallback((t: LoggedThrow) => void send(t.photo, t.photo, t.seen), [send]);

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
    const old = items.find((i) => i.logId === logId);
    setItems((prev) => prev.map((i) => (i.logId === logId ? { ...i, ...patch } : i)));
    if (costDelta) setTotal((t) => t + costDelta);
    if (old && patch.kg !== undefined) setTotalKg((t) => t + (patch.kg ?? 0) - old.kg);
  }

  const logHandRef = useRef<HTMLDivElement>(null);
  const shiftRef = useRef<HTMLElement>(null);
  const toReview = items.filter((i) => i.needsReview).length;
  const scrollTo = (el: HTMLElement | null) => el?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <div>
      {/* the camera is the page: full width, full height under the top bar */}
      <section data-camera-screen aria-label="Bin camera" className="relative h-[calc(100dvh-3.5rem)] w-full overflow-hidden bg-black">
        <video ref={videoRef} autoPlay playsInline muted className={`h-full w-full ${source === "phone" ? "object-contain" : "object-cover"}`} />
        <Viewfinder recording={auto} />
        <LiveOverlay videoRef={videoRef} ready={ready} onThrow={auto ? onThrow : undefined} fit={source === "phone" ? "contain" : "cover"} />
        {source === "phone" && !ready && (
          <div className="absolute inset-0 z-10 grid place-items-center bg-ink/90 p-6">
            <div className="flex max-w-2xl flex-col items-center gap-6 text-white sm:flex-row sm:items-center">
              <div className="size-52 shrink-0 rounded-[1.5rem] bg-white p-3 shadow-xl">
                {qr ? <div aria-label="QR code to open the phone camera" role="img" className="size-full [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: qr.svg }} /> : null}
              </div>
              <div className="text-center sm:text-left">
                <p className="font-display text-3xl font-extrabold">Use your phone as the camera</p>
                <ol className="mt-3 space-y-1.5 text-sm text-white/80">
                  <li>1. Connect the phone to the same Wi-Fi as this computer.</li>
                  <li>2. Scan this code with the phone&apos;s camera and open the link.</li>
                  <li>3. Allow the camera, then point the phone down at the bin.</li>
                </ol>
                <p role="status" className="mt-4 font-robot text-sm tracking-wide text-scan">
                  {link === "connecting" ? "Phone found, connecting…" : link === "lost" ? "The phone dropped out. It reconnects by itself." : "Waiting for the phone…"}
                </p>
                <button onClick={() => pickSource("this")} className="mt-4 rounded-full bg-white/10 px-4 py-2 text-sm hover:bg-white/20">
                  Use this computer&apos;s camera instead
                </button>
              </div>
            </div>
          </div>
        )}
        {source === "this" && !ready && (camError || asking) && (
          <div className="absolute inset-0 z-10 grid place-items-center bg-black/60 p-8 text-center">
            <div className="max-w-sm text-white/85">
              <p className="font-display text-2xl font-extrabold">{asking ? "Waiting for camera permission" : "Camera is off"}</p>
              <p className="mt-2 text-sm text-white/70">
                {asking ? "Your browser is asking to use the camera. Choose Allow." : camError}
              </p>
              {!asking && (
                <button
                  onClick={() => void startCamera()}
                  className="mt-5 rounded-full bg-lime px-6 py-3 font-display text-lg font-black text-white shadow-lg shadow-black/30 hover:brightness-110"
                >
                  Turn on camera
                </button>
              )}
            </div>
          </div>
        )}

        <div className="absolute top-8 left-8 flex flex-col items-start gap-2 sm:top-10 sm:left-10">
          <div className="flex items-center gap-2">
            <RecBadge recording={auto && ready} since={recSince} />
            {auto && ready && (
              <span className="rounded-md bg-black/45 px-2.5 py-1 font-robot text-xs tracking-widest text-white/80 uppercase backdrop-blur-sm">
                {source === "phone" ? "Watching · phone" : "Watching"}
              </span>
            )}
          </div>
          {readouts.map((r) => (
            <RoboReadout key={r.key} readout={r} />
          ))}
        </div>
        <button
          onClick={() => scrollTo(shiftRef.current)}
          className="absolute right-4 top-4 rounded-2xl bg-black/60 px-4 py-2 text-right text-white backdrop-blur hover:bg-black/75"
        >
          <span className="block text-[11px] text-white/65">Food binned this week</span>
          <span key={totalKg.toFixed(2)} className="bump block font-display text-2xl font-extrabold text-scan tabular-nums">
            {fmtKg(totalKg)}
          </span>
          <span className="block text-[11px] text-white/65 tabular-nums">{fmtEur(total)} of food</span>
        </button>

        <FirstTimeTip />

        <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 bg-gradient-to-t from-black/80 via-black/35 to-transparent px-4 pb-5 pt-20">
          {busy && <p className="rounded-full bg-black/70 px-4 py-1.5 font-mono text-sm text-white">Reading the throw…</p>}
          {notice && (
            <p
              role="status"
              className={`max-w-xl rounded-2xl px-4 py-2.5 text-center text-sm ${notice.tone === "warn" ? "bg-tomato text-white" : "bg-white/90 text-ink"}`}
            >
              {notice.text}
              {visionDown && (
                <button onClick={() => scrollTo(logHandRef.current)} className="ml-2 font-semibold underline">
                  Log by hand ↓
                </button>
              )}
            </p>
          )}
          {toReview > 0 && (
            <button onClick={() => scrollTo(shiftRef.current)} className="rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-ink shadow">
              Check {toReview} throw{toReview > 1 ? "s" : ""} below ↓
            </button>
          )}

          {/* Auto-log is the main way to use it: start it once, then just throw */}
          <button
            onClick={() => {
              setRecSince(auto ? null : Date.now());
              setAuto((a) => !a);
            }}
            disabled={!ready}
            aria-pressed={auto}
            className={`flex items-center gap-3 whitespace-nowrap rounded-full px-7 py-4 font-display text-xl font-black sm:px-10 sm:text-2xl shadow-lg shadow-black/30 transition active:scale-[0.98] disabled:opacity-50 ${
              auto ? "bg-white text-ink hover:bg-white/90" : "bg-lime text-white hover:brightness-110"
            }`}
          >
            <span aria-hidden className={`size-3.5 rounded-full ${auto ? "animate-pulse bg-tomato" : "bg-white"}`} />
            {auto ? "Auto-log on · tap to pause" : "Start auto-log"}
          </button>
          <p className="text-xs text-white/70">
            {auto ? "Throw food in the bin as you work. Each throw is logged by itself and shows in Today." : "Paused: throws aren't being logged."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              onClick={capture}
              disabled={!ready || busy}
              className="rounded-full bg-black/55 px-5 py-2.5 text-sm font-semibold text-white backdrop-blur hover:bg-black/75 disabled:opacity-50"
            >
              Log one throw now
            </button>
            <button
              onClick={() => pickSource(source === "phone" ? "this" : "phone")}
              className="rounded-full bg-black/55 px-5 py-2.5 text-sm text-white backdrop-blur hover:bg-black/75"
            >
              {source === "phone" ? "Use this computer's camera" : "Use phone as camera"}
            </button>
            <label className="cursor-pointer rounded-full bg-black/55 px-5 py-2.5 text-sm text-white backdrop-blur hover:bg-black/75">
              Upload photo
              <input type="file" accept="image/*" className="sr-only" onChange={(e) => e.target.files?.[0] && onPhoto(e.target.files[0])} />
            </label>
          </div>
        </div>

        <button
          onClick={() => scrollTo(shiftRef.current)}
          aria-label="Show this shift and more below"
          className="absolute bottom-4 right-4 hidden rounded-full bg-black/55 px-4 py-2 text-sm text-white backdrop-blur hover:bg-black/75 md:block"
        >
          This shift{items.length ? ` (${items.length})` : ""} ↓
        </button>
      </section>

      {/* a short scroll below: what was logged, typing it in by hand, tips */}
      <div className="mx-auto grid max-w-[90rem] gap-4 px-4 py-6 lg:grid-cols-[1.4fr_1fr_1fr] lg:px-6">
        <section ref={shiftRef} className="scroll-mt-20 rounded-[1.75rem] bg-white px-5 py-4 text-sm shadow-sm" aria-label="This session">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-lg font-extrabold">This shift</h2>
            <span className="text-xs text-ink-soft">
              {items.length} logged · this week {fmtKg(totalKg)} binned
            </span>
          </div>
          {items.length === 0 ? (
            <p className="py-8 text-center text-ink-soft">Nothing yet. Each throw shows up here with its weight.</p>
          ) : (
            <ul className="mt-2">
              {items.map((it) => (
                <li key={it.logId} className="print-in border-b border-steel-dark/70 py-2.5 last:border-0">
                  <div className="flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element -- local data: URL thumbnail, nothing to optimize */}
                    {it.thumb ? <img src={it.thumb} alt="" className="size-11 rounded-xl object-cover" /> : (
                      <span aria-hidden className="grid size-11 place-items-center rounded-xl bg-row"><FoodIcon name={it.label} size={32} /></span>
                    )}
                    <span className="min-w-0 flex-1 leading-5">
                      <span className="block truncate font-semibold">{it.label}</span>
                      <span className="text-xs text-ink-soft">
                        {fmtAmount(it.kg, unitOf(catalog, it.ingredientId))}{it.spoiled ? " · spoiled" : ""} · {it.source === "hand" ? "by hand" : `camera ${Math.round((it.confidence ?? 0) * 100)}%`}
                      </span>
                    </span>
                    <span className="text-xs text-ink-soft tabular-nums">
                      {it.cost > 0 ? `−${fmtEur(it.cost)}` : "—"}
                    </span>
                  </div>
                  {it.needsReview && <ConfirmCard item={it} catalog={catalog} onDone={update} onRemoved={(id, cost) => {
                    setItems((prev) => prev.filter((p) => p.logId !== id));
                    setTotal((t) => t - cost);
                    setTotalKg((t) => t - (items.find((p) => p.logId === id)?.kg ?? 0));
                  }} />}
                </li>
              ))}
            </ul>
          )}
        </section>
        <div ref={logHandRef} className="scroll-mt-20">
          <ManualLog
            catalog={catalog}
            highlight={visionDown}
            onLogged={(it) => {
              setItems((prev) => [it, ...prev]);
              setTotal((t) => t + it.cost);
              setTotalKg((t) => t + it.kg);
            }}
          />
        </div>
        <div className="rounded-[1.75rem] bg-white p-5 text-sm shadow-sm">
          <h2 className="font-display text-lg font-bold">Getting a good weight</h2>
          <ul className="mt-2 space-y-1.5 text-ink-soft">
            <li>✋ Keep your hand in the shot: it&apos;s the ruler for size.</li>
            <li>🍌 Spread pieces out so each one can be counted.</li>
            <li>🥛 For milk, show the carton so the AI can see how full it is.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

const TIP_KEY = "zwk-bin-tip-seen";

/** Three steps for a first-time user, over the camera. Hidden for good once closed. */
function FirstTimeTip() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShow(localStorage.getItem(TIP_KEY) !== "1"), 0);
    return () => clearTimeout(t);
  }, []);
  if (!show) return null;
  const close = () => {
    localStorage.setItem(TIP_KEY, "1");
    setShow(false);
  };
  return (
    <div className="absolute left-1/2 top-16 w-[min(92%,34rem)] -translate-x-1/2 rounded-[1.5rem] bg-white/95 p-4 text-ink shadow-xl backdrop-blur">
      <div className="flex items-start justify-between gap-3">
        <p className="font-display text-lg font-extrabold">How to log a throw</p>
        <button onClick={close} aria-label="Close tips" className="rounded-full px-2 text-lg leading-none text-ink-soft hover:text-ink">
          ×
        </button>
      </div>
      <ol className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
        {["Tap Start auto-log once", "Throw food in the bin as you work: no need to stop", "Scroll down to check the name and weight"].map((t, i) => (
          <li key={t} className="flex gap-2 rounded-2xl bg-row p-2.5">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-ink text-xs font-bold text-scan">{i + 1}</span>
            {t}
          </li>
        ))}
      </ol>
      <button onClick={close} className="mt-3 w-full rounded-full bg-ink py-2 text-sm font-semibold text-white">
        Got it
      </button>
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
  const unit = unitOf(catalog, ingredientId);
  const asText = (n: number) => (n < 1 && unit === "kg" ? `${Math.round(n * 1000)} g` : `${Math.round(n * 100) / 100} ${unit}`);
  const [kg, setKg] = useState(asText(item.kg));
  const [saving, setSaving] = useState(false);
  // one piece of what's picked (one banana, one handful of spinach), so a cook can fix a count in a tap
  const pieceName = catalog.find((c) => c.id === ingredientId)?.name ?? item.label;
  const piece = pieceKg(pieceName) ?? (unit === "kg" ? 0.05 : 0.25);
  const step = (dir: 1 | -1) => {
    const now = parseAmount(kg);
    const next = Math.max(piece, Math.round(((now > 0 ? now : 0) + dir * piece) * 1000) / 1000);
    setKg(asText(next));
  };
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
      <div className="mt-2 flex items-center gap-2">
        <button type="button" aria-label="One piece less" onClick={() => step(-1)} className="h-7 w-7 rounded-full border border-steel-dark bg-white font-bold">
          −
        </button>
        <button type="button" aria-label="One piece more" onClick={() => step(1)} className="h-7 w-7 rounded-full border border-steel-dark bg-white font-bold">
          +
        </button>
        <span className="text-ink-soft">one piece ≈ {asText(piece)}</span>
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
      className={`rounded-[1.75rem] border p-5 ${highlight ? "border-tomato bg-tomato-soft/40" : "border-transparent bg-white shadow-sm"}`}
    >
      <h2 className="font-display text-lg font-bold">Log by hand</h2>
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
