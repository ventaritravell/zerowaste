"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { coverTransform, toScreenBox } from "./overlay";
import { Tracker, type NamedBox } from "./tracker";
import type { YoloBox } from "./yolo";

const ASK_GAP_MS = 700; // at most ~1.4 naming calls a second, and only while something new is on screen
const SCAN_GAP_MS = 1800; // looking for food YOLO can't see, only while the picture moves
const RETRY_REJECTED_MS = 2500;
const SCAN = "#8f97ff";
// The foods YOLO itself can name (COCO classes), shown the moment it sees them; Gemini names the rest
// and can still rename these. Below this score YOLO's guess is too shaky to show.
const YOLO_FOODS: Record<string, string> = { banana: "Banana", apple: "Apple", orange: "Orange", broccoli: "Broccoli", carrot: "Carrot" };
const SHOW_GUESS_ABOVE = 0.3;
const INK = "#0b0d12";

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
 * sticks to its box. The REC badge, frame and throw readout live in CameraHud.
 */
export function LiveOverlay({ videoRef, ready }: { videoRef: RefObject<HTMLVideoElement | null>; ready: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<"loading" | "on" | "off">("loading");
  const [aiNote, setAiNote] = useState<string | null>(null);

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
        if (lastResult) tracker.keepMs = Math.min(1500, Math.max(450, (at - lastResult) * 2.5));
        lastResult = at;
        if (!v?.videoWidth || !view.cw) return;
        const t = coverTransform(v.videoWidth, v.videoHeight, view.cw, view.ch);
        tracker.detect(
          m.boxes!.map((b) => ({ ...toScreenBox({ originX: b.x, originY: b.y, width: b.w, height: b.h }, t),
            label: YOLO_FOODS[b.label] && b.score >= SHOW_GUESS_ABOVE ? b.label : null,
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
        const yoloName = b.guess ? YOLO_FOODS[b.guess] : undefined;
        const rejected = !b.name && !yoloName && rejectedAt.has(b.id);
        if (rejected) continue;
        // Gemini's name wins; until it answers, YOLO's own name for the foods it knows, else SCANNING
        const named = !!(b.name || yoloName);
        const text = (b.name ?? yoloName ?? "scanning…").toLowerCase();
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
      {ready && chip && (
        <span className="absolute top-[4.25rem] left-6 rounded-full bg-black/60 px-3 py-1 font-mono text-[11px] tracking-wider text-white/80 uppercase sm:left-8">
          {chip}
        </span>
      )}
    </>
  );
}
