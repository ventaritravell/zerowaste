"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { fmtKg } from "@/domain/format";
import { co2eOf } from "@/domain/metrics";
import { coverTransform, toScreenBox } from "./overlay";
import { Tracker, type NamedBox } from "./tracker";
import type { YoloBox } from "./yolo";

const ASK_GAP_MS = 500; // at most ~2 naming calls a second, and only while something new is on screen
const SCAN_GAP_MS = 1800; // looking for food YOLO can't see, only while the picture moves
const RETRY_REJECTED_MS = 2500;
const SCAN = "#8f97ff";
// YOLO only says *where* food is. Its own names (COCO's "apple", "orange") called lemons oranges and
// tomatoes apples, so they are never shown: a box says "scanning…" until Gemini names it.
const INK = "#0b0d12";
/** Frames go to YOLO at this width: it works at 640 px anyway, and a smaller picture moves faster. */
const YOLO_FRAME_W = 640;
const MAX_CARDS = 4;

export type LiveItem = { id: number; n: number; name: string; kg: number | null; inCatalog: boolean };

function frameJpeg(v: HTMLVideoElement) {
  // big enough for Gemini to tell a lemon from an orange
  const scale = Math.min(1, 768 / v.videoWidth);
  const c = document.createElement("canvas");
  c.width = Math.round(v.videoWidth * scale);
  c.height = Math.round(v.videoHeight * scale);
  c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.7);
}

/**
 * Live boxes over the bin camera. YOLO11n, in a background worker, finds *where* things are as often
 * as the device allows and a tracker glides the boxes; Gemini names each new thing once and the name
 * sticks to its box. The REC badge, frame and throw readout live in CameraHud.
 */
export function LiveOverlay({ videoRef, ready }: { videoRef: RefObject<HTMLVideoElement | null>; ready: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<"loading" | "on" | "off">("loading");
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [live, setLive] = useState<LiveItem[]>([]);

  useEffect(() => {
    if (!ready) return;
    let raf = 0;
    let stopped = false;
    let last = performance.now();
    let yoloReady = false;
    let inFlight = false;
    let lastResult = 0;
    let view = { cw: 0, ch: 0 }; // overlay size, for placing boxes that arrive between frames
    let asking = false;
    let lastAsk = 0;
    let backoffUntil = 0;
    let lastMotion = 0;
    let lastSample = 0;
    let prevLuma: Uint8ClampedArray | null = null;
    let sentW = 0; // width of the frame YOLO is working on, to scale its boxes back to the video
    let liveKey = "";
    let lastLive = 0;
    const rejectedAt = new Map<number, number>();
    const tracker = new Tracker();
    const sample = document.createElement("canvas");
    sample.width = 48;
    sample.height = 36;
    const sctx = sample.getContext("2d", { willReadFrequently: true })!;
    // box labels in the same robot type as the throw readout
    const robot = getComputedStyle(document.documentElement).getPropertyValue("--font-plex-mono").trim() || "ui-monospace, monospace";

    // classic worker: Turbopack bundles workers with importScripts, which module workers refuse
    const worker = new Worker(new URL("./yolo.worker.ts", import.meta.url));
    worker.onmessage = (e: MessageEvent<{ type: "ready" | "error" | "boxes"; boxes?: YoloBox[]; backend?: string; ms?: number; prepMs?: number; runMs?: number; message?: string }>) => {
      if (stopped) return;
      const m = e.data;
      // for checking on a phone: <canvas data-yolo="webgpu · 38 ms · 2 boxes">
      const c = canvasRef.current;
      if (c) {
        if (m.type === "ready") c.dataset.yolo = m.backend!;
        else if (m.type === "error") c.dataset.yoloError = m.message!.slice(0, 200);
        else c.dataset.yolo = `${c.dataset.backend ?? ""} · ${m.ms} ms (prep ${m.prepMs}, model ${m.runMs}) · ${m.boxes!.length} boxes`;
        if (m.type === "ready") c.dataset.backend = m.backend!;
      }
      if (m.type === "ready") {
        yoloReady = true;
        setStatus("on");
      } else if (m.type === "error") {
        inFlight = false;
        if (!yoloReady) setStatus("off");
      } else if (m.type === "boxes") {
        inFlight = false;
        const v = videoRef.current;
        const at = performance.now();
        // slow devices detect less often: keep boxes alive across the gap so they don't blink
        if (lastResult) {
          const gap = at - lastResult;
          tracker.keepMs = Math.min(1500, Math.max(450, gap * 2.5));
          // keep a moving box moving until the next detection lands, so it follows the hand
          tracker.coastMs = Math.min(320, Math.max(120, gap * 1.2));
        }
        lastResult = at;
        if (!v?.videoWidth || !view.cw || !sentW) return;
        const k = v.videoWidth / sentW;
        const t = coverTransform(v.videoWidth, v.videoHeight, view.cw, view.ch);
        tracker.detect(
          m.boxes!.map((b) => ({ ...toScreenBox({ originX: b.x * k, originY: b.y * k, width: b.w * k, height: b.h * k }, t),
            label: null,
            score: b.score,
          })),
          at,
        );
      }
    };
    worker.onerror = (e) => {
      if (canvasRef.current) canvasRef.current.dataset.yoloError = String(e.message || "worker failed to start");
      if (!yoloReady) setStatus("off");
    };

    async function ask(v: HTMLVideoElement, cw: number, ch: number, now: number) {
      asking = true;
      lastAsk = now;
      const waiting = tracker.unnamed(now).map((t) => t.id);
      const shot = tracker.snapshot(); // where every box was in the photo we send
      try {
        const res = await fetch("/api/identify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ image: frameJpeg(v) }),
        });
        if (!res.ok) {
          backoffUntil = performance.now() + (res.status === 401 ? 60_000 : 5000);
          setAiNote(res.status === 401 ? "log in for names" : "AI names paused");
          return;
        }
        setAiNote(null);
        const { items } = (await res.json()) as { items: { name: string; inCatalog: boolean; kg: number | null; x: number; y: number; w: number; h: number }[] };
        const t = coverTransform(v.videoWidth, v.videoHeight, cw, ch);
        const named: NamedBox[] = items.map((i) => ({
          ...toScreenBox({ originX: i.x * v.videoWidth, originY: i.y * v.videoHeight, width: i.w * v.videoWidth, height: i.h * v.videoHeight }, t),
          name: i.name,
          inCatalog: i.inCatalog,
          kg: i.kg,
        }));
        const at = performance.now();
        tracker.name(named, at, shot);
        // boxes Gemini looked at and didn't call food: hide them for a while
        for (const id of waiting) {
          const tr = tracker.tracks.find((x) => x.id === id);
          if (tr && !tr.name) rejectedAt.set(id, at);
        }
      } catch {
        backoffUntil = performance.now() + 5000;
        setAiNote("AI names paused");
      } finally {
        asking = false;
      }
    }

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const dt = now - last;
      last = now;
      const v = videoRef.current;
      const c = canvasRef.current;
      if (!v || !c || !v.videoWidth) return;
      const dpr = window.devicePixelRatio || 1;
      const cw = c.clientWidth;
      const ch = c.clientHeight;
      if (c.width !== Math.round(cw * dpr)) c.width = Math.round(cw * dpr);
      if (c.height !== Math.round(ch * dpr)) c.height = Math.round(ch * dpr);
      const ctx = c.getContext("2d")!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);

      view = { cw, ch };
      if (yoloReady && !inFlight && v.readyState >= 2) {
        inFlight = true;
        const w = Math.min(YOLO_FRAME_W, v.videoWidth);
        const h = Math.round((v.videoHeight * w) / v.videoWidth);
        createImageBitmap(v, { resizeWidth: w, resizeHeight: h, resizeQuality: "low" })
          .then((bitmap) => {
            sentW = bitmap.width;
            return bitmap;
          })
          .then((bitmap) => worker.postMessage({ type: "frame", bitmap }, [bitmap]))
          .catch(() => {
            inFlight = false;
          });
      }
      tracker.detect([], now); // expire boxes that YOLO stopped seeing
      tracker.step(dt);

      // cheap motion check, a few times a second: only then is it worth asking Gemini to scan
      if (now - lastSample > 250) {
        lastSample = now;
        sctx.drawImage(v, 0, 0, 48, 36);
        const px = sctx.getImageData(0, 0, 48, 36).data;
        if (prevLuma) {
          let diff = 0;
          for (let i = 1; i < px.length; i += 4) diff += Math.abs(px[i] - prevLuma[i]);
          if (diff / (px.length / 4) > 10) lastMotion = now;
        }
        prevLuma = new Uint8ClampedArray(px);
      }

      const waiting = tracker.unnamed(now).filter((t) => !rejectedAt.has(t.id) || now - rejectedAt.get(t.id)! > RETRY_REJECTED_MS);
      const wantsNames = waiting.length > 0 && now - lastAsk > ASK_GAP_MS;
      // look again while things move, even with boxes up: peels and leaves YOLO can't box still get found
      const wantsScan = now - lastMotion < 1500 && now - lastAsk > SCAN_GAP_MS;
      if (!asking && now > backoffUntil && (wantsNames || wantsScan)) void ask(v, cw, ch, now);

      // the side cards follow the named boxes; React only re-renders when what they say changes
      // numbered left to right, so a box and its card share a number that doesn't jump when a box is re-found
      const namedTracks = tracker.tracks.filter((b) => b.name).sort((a, b) => a.target.x - b.target.x);
      const numberOf = new Map(namedTracks.map((b, i) => [b.id, i + 1]));
      if (now - lastLive > 200) {
        lastLive = now;
        const items: LiveItem[] = namedTracks
          .slice(0, MAX_CARDS)
          .map((b) => ({ id: b.id, n: numberOf.get(b.id)!, name: b.name!, kg: b.kg, inCatalog: b.inCatalog }));
        const key = items.map((i) => `${i.n}:${i.name}:${i.kg}:${i.inCatalog}`).join("|");
        if (key !== liveKey) {
          liveKey = key;
          setLive(items);
        }
      }

      ctx.textBaseline = "middle";
      for (const b of tracker.tracks) {
        if (!b.name && rejectedAt.has(b.id)) continue;
        const named = !!b.name;
        const n = numberOf.get(b.id);
        const text = named ? `${n} · ${b.name!.toLowerCase()}${b.kg ? ` · ≈${fmtKg(b.kg)}` : ""}` : "scanning…";
        if (named) {
          // corner brackets, like the boxes on the presentation page
          const k = Math.max(10, Math.min(28, b.w / 4, b.h / 4));
          ctx.lineWidth = 3;
          ctx.strokeStyle = SCAN;
          ctx.beginPath();
          for (const [cx, cy, dx, dy] of [
            [b.x, b.y, 1, 1],
            [b.x + b.w, b.y, -1, 1],
            [b.x, b.y + b.h, 1, -1],
            [b.x + b.w, b.y + b.h, -1, -1],
          ]) {
            ctx.moveTo(cx + dx * k, cy);
            ctx.lineTo(cx, cy);
            ctx.lineTo(cx, cy + dy * k);
          }
          ctx.stroke();
        } else {
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = "rgba(255,255,255,0.7)";
          ctx.setLineDash([6, 6]);
          ctx.strokeRect(b.x, b.y, b.w, b.h);
          ctx.setLineDash([]);
        }
        ctx.font = `14px ${robot}`;
        const tw = ctx.measureText(text).width + 18;
        const ty = b.y > 34 ? b.y - 34 : b.y + 6;
        ctx.fillStyle = named ? "rgba(255,255,255,0.94)" : "rgba(11,12,16,0.7)";
        ctx.beginPath();
        ctx.roundRect(b.x, ty, tw, 26, 5);
        ctx.fill();
        ctx.fillStyle = named ? INK : "rgba(255,255,255,0.85)";
        ctx.fillText(text, b.x + 9, ty + 13);
      }
    };
    raf = requestAnimationFrame(draw);

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      worker.terminate();
    };
  }, [ready, videoRef]);

  const chip = status === "loading" ? "detector loading…" : status === "off" ? "live boxes off" : aiNote;
  return (
    <>
      <canvas ref={canvasRef} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />
      {ready && live.length > 0 && <LiveCards items={live} />}
      {ready && chip && (
        <span className="absolute top-[4.25rem] left-6 rounded-full bg-black/60 px-3 py-1 font-mono text-[11px] tracking-wider text-white/80 uppercase sm:left-8">
          {chip}
        </span>
      )}
    </>
  );
}

/** One card per named food on the right of the picture: what it is, about how much, and its CO2e. */
function LiveCards({ items }: { items: LiveItem[] }) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none absolute top-28 right-4 flex w-[min(14rem,42vw)] flex-col gap-2 sm:right-8 sm:w-56"
    >
      {items.map((it) => (
        <div
          key={`${it.n}-${it.name}`}
          className="print-in rounded-[14px] border border-white/12 bg-[#0b0c10d9] px-3.5 py-2.5 font-mono text-[12px] leading-relaxed text-white shadow-xl backdrop-blur-sm"
        >
          <p className="mb-0.5 flex items-center justify-between text-[11px] text-scan">
            <span>zwk-vision · #{it.n}</span>
            <span className="rec-blink" aria-hidden>
              █
            </span>
          </p>
          <p className="truncate">
            <span className="text-white/55">ITEM.... </span>
            {it.name}
          </p>
          <p>
            <span className="text-white/55">WEIGHT.. </span>
            {it.kg ? `≈ ${fmtKg(it.kg)}` : "weighing…"}
          </p>
          {it.kg ? (
            <p>
              <span className="text-white/55">CO2E.... </span>≈ {fmtKg(co2eOf(it.kg))}
            </p>
          ) : null}
          <p className={it.inCatalog ? "text-[#7dffb0]" : "text-white/55"}>{it.inCatalog ? "✓ on your stock list" : "not on your stock list"}</p>
        </div>
      ))}
    </div>
  );
}
