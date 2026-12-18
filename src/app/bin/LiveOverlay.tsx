"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { coverTransform, fmtClock, toScreenBox } from "./overlay";
import { Tracker, type NamedBox } from "./tracker";
import type { YoloBox } from "./yolo";

const ASK_GAP_MS = 700; // at most ~1.4 naming calls a second, and only while something new is on screen
const SCAN_GAP_MS = 1800; // looking for food YOLO can't see, only while the picture moves
const RETRY_REJECTED_MS = 2500;
const FLASH_MS = 2600;
const LIME = "#c5e81e";
const INK = "#133311";

export type Flash = { text: string; at: number };

function frameJpeg(v: HTMLVideoElement) {
  const scale = Math.min(1, 512 / v.videoWidth);
  const c = document.createElement("canvas");
  c.width = Math.round(v.videoWidth * scale);
  c.height = Math.round(v.videoHeight * scale);
  c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.7);
}

/**
 * Live boxes over the bin camera. YOLO11n, in a background worker, finds *where* things are as often
 * as the device allows and a tracker glides the boxes; Gemini names each new thing once and the name
 * sticks to its box.
 */
export function LiveOverlay({ videoRef, ready, flash }: { videoRef: RefObject<HTMLVideoElement | null>; ready: boolean; flash: Flash | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const flashRef = useRef<Flash | null>(flash);
  const [status, setStatus] = useState<"loading" | "on" | "off">("loading");
  const [aiNote, setAiNote] = useState<string | null>(null);

  useEffect(() => {
    flashRef.current = flash;
  }, [flash]);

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
    const rejectedAt = new Map<number, number>();
    const tracker = new Tracker();
    const started = performance.now();
    const sample = document.createElement("canvas");
    sample.width = 48;
    sample.height = 36;
    const sctx = sample.getContext("2d", { willReadFrequently: true })!;

    // classic worker: Turbopack bundles workers with importScripts, which module workers refuse
    const worker = new Worker(new URL("./yolo.worker.ts", import.meta.url));
    worker.onmessage = (e: MessageEvent<{ type: "ready" | "error" | "boxes"; boxes?: YoloBox[]; backend?: string; ms?: number; message?: string }>) => {
      if (stopped) return;
      const m = e.data;
      // for checking on a phone: <canvas data-yolo="webgpu · 38 ms · 2 boxes">
      const c = canvasRef.current;
      if (c) {
        if (m.type === "ready") c.dataset.yolo = m.backend!;
        else if (m.type === "error") c.dataset.yoloError = m.message!.slice(0, 200);
        else c.dataset.yolo = `${c.dataset.yolo?.split(" ")[0]} · ${m.ms} ms · ${m.boxes!.length} boxes`;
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
        if (lastResult) tracker.keepMs = Math.min(1500, Math.max(450, (at - lastResult) * 2.5));
        lastResult = at;
        if (!v?.videoWidth || !view.cw) return;
        const t = coverTransform(v.videoWidth, v.videoHeight, view.cw, view.ch);
        tracker.detect(
          m.boxes!.map((b) => ({ ...toScreenBox({ originX: b.x, originY: b.y, width: b.w, height: b.h }, t), label: null, score: b.score })),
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
        const { items } = (await res.json()) as { items: { name: string; inCatalog: boolean; x: number; y: number; w: number; h: number }[] };
        const t = coverTransform(v.videoWidth, v.videoHeight, cw, ch);
        const named: NamedBox[] = items.map((i) => ({
          ...toScreenBox({ originX: i.x * v.videoWidth, originY: i.y * v.videoHeight, width: i.w * v.videoWidth, height: i.h * v.videoHeight }, t),
          name: i.name,
          inCatalog: i.inCatalog,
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
        createImageBitmap(v)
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
      const wantsScan = tracker.tracks.length === 0 && now - lastMotion < 1500 && now - lastAsk > SCAN_GAP_MS;
      if (!asking && now > backoffUntil && (wantsNames || wantsScan)) void ask(v, cw, ch, now);

      ctx.textBaseline = "middle";
      for (const b of tracker.tracks) {
        const rejected = !b.name && rejectedAt.has(b.id);
        if (rejected) continue;
        const named = !!b.name;
        const text = named ? b.name!.toUpperCase() : "SCANNING…"; // never show the small model's guesses: they're often wrong
        ctx.lineWidth = named ? 3 : 2;
        ctx.strokeStyle = named ? LIME : "rgba(255,255,255,0.9)";
        ctx.setLineDash(named ? [] : [8, 6]);
        ctx.strokeRect(b.x, b.y, b.w, b.h);
        ctx.setLineDash([]);
        ctx.font = "800 14px ui-monospace, SFMono-Regular, Menlo, monospace";
        const tw = ctx.measureText(text).width + 16;
        const ty = b.y > 26 ? b.y - 26 : b.y;
        ctx.fillStyle = named ? LIME : "rgba(255,255,255,0.9)";
        ctx.fillRect(b.x - (named ? 1.5 : 1), ty, tw, 26);
        ctx.fillStyle = INK;
        ctx.fillText(text, b.x + 7, ty + 13);
      }

      // REC clock, top centre (the buttons sit at the bottom)
      const clock = fmtClock(now - started);
      ctx.font = "700 20px ui-monospace, SFMono-Regular, Menlo, monospace";
      const cwid = ctx.measureText(clock).width + 24;
      ctx.fillStyle = "rgba(19,51,17,0.78)";
      ctx.beginPath();
      ctx.roundRect((cw - cwid) / 2, 16, cwid, 34, 8);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(clock, (cw - cwid) / 2 + 12, 33);

      // LOGGED tag after a saved throw, under the clock
      const f = flashRef.current;
      if (f && Date.now() - f.at < FLASH_MS) {
        ctx.globalAlpha = Math.min(1, (FLASH_MS - (Date.now() - f.at)) / 500);
        ctx.font = "900 18px ui-sans-serif, system-ui, sans-serif";
        const text = `LOGGED · ${f.text}`;
        const w = ctx.measureText(text).width + 28;
        ctx.fillStyle = LIME;
        ctx.beginPath();
        ctx.roundRect((cw - w) / 2, 60, w, 38, 19);
        ctx.fill();
        ctx.fillStyle = INK;
        ctx.fillText(text, (cw - w) / 2 + 14, 79);
        ctx.globalAlpha = 1;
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
      {ready && chip && (
        <span className="absolute right-3 top-3 rounded-full bg-black/60 px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-white/80">
          {chip}
        </span>
      )}
    </>
  );
}
