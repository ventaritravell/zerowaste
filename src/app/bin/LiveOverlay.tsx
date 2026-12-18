"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { ObjectDetector } from "@mediapipe/tasks-vision";
import { coverTransform, fmtClock, toScreenBox } from "./overlay";
import { Tracker, type NamedBox } from "./tracker";

// Pinned to the installed package version so the WASM matches the JS.
const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm";
const MODEL =
  "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite";
/** Things that are never the food being thrown away; everything else gets a box and Gemini decides. */
const NOT_FOOD = [
  "person", "chair", "couch", "bed", "dining table", "toilet", "tv", "laptop", "mouse", "remote", "keyboard",
  "cell phone", "book", "clock", "sink", "refrigerator", "oven", "microwave", "toaster", "car", "bus", "truck",
  "bicycle", "motorcycle", "airplane", "train", "boat", "traffic light", "stop sign", "bench", "cat", "dog", "tie",
];
const ASK_GAP_MS = 700; // at most ~1.4 naming calls a second, and only while something new is on screen
const SCAN_GAP_MS = 1800; // looking for food the fast detector can't see, only while the picture moves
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
 * Live boxes over the bin camera. An on-device detector finds *where* things are every frame and a
 * tracker glides the boxes; Gemini names each new thing once and the name sticks to its box.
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
    let detector: ObjectDetector | null = null;
    let raf = 0;
    let stopped = false;
    let last = performance.now();
    let lastDetect = 0;
    let detectCost = 0; // ms the last detection took; slow phones detect less often so the video stays smooth
    const small = document.createElement("canvas"); // the detector looks at a small copy: much cheaper on phones
    const smallCtx = small.getContext("2d")!;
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

    import("@mediapipe/tasks-vision")
      .then(async ({ FilesetResolver, ObjectDetector }) => {
        const files = await FilesetResolver.forVisionTasks(WASM);
        const make = (delegate: "GPU" | "CPU") =>
          ObjectDetector.createFromOptions(files, {
            baseOptions: { modelAssetPath: MODEL, delegate },
            runningMode: "VIDEO",
            scoreThreshold: 0.25,
            maxResults: 6,
            categoryDenylist: NOT_FOOD,
          });
        return make("GPU").catch(() => make("CPU"));
      })
      .then((d) => {
        if (stopped) return d.close();
        detector = d;
        setStatus("on");
      })
      .catch(() => setStatus("off"));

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

      if (detector && v.readyState >= 2 && now - lastDetect >= detectCost * 1.3) {
        const t0 = performance.now();
        lastDetect = now;
        const sw = Math.min(384, v.videoWidth);
        const sh = Math.round((v.videoHeight * sw) / v.videoWidth);
        if (small.width !== sw || small.height !== sh) [small.width, small.height] = [sw, sh];
        smallCtx.drawImage(v, 0, 0, sw, sh);
        const up = v.videoWidth / sw;
        const t = coverTransform(v.videoWidth, v.videoHeight, cw, ch);
        const dets = detector.detectForVideo(small, now).detections.flatMap((d) => {
          const cat = d.categories[0];
          const b = d.boundingBox;
          return cat && b
            ? [{ ...toScreenBox({ originX: b.originX * up, originY: b.originY * up, width: b.width * up, height: b.height * up }, t), label: null, score: cat.score }]
            : [];
        });
        tracker.detect(dets, now);
        detectCost = detectCost * 0.7 + (performance.now() - t0) * 0.3;
      } else {
        tracker.detect([], now); // still expire boxes when the detector isn't running this frame
      }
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

      // REC clock, bottom centre
      const clock = fmtClock(now - started);
      ctx.font = "700 20px ui-monospace, SFMono-Regular, Menlo, monospace";
      const cwid = ctx.measureText(clock).width + 24;
      ctx.fillStyle = "rgba(19,51,17,0.78)";
      ctx.beginPath();
      ctx.roundRect((cw - cwid) / 2, ch - 46, cwid, 34, 8);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(clock, (cw - cwid) / 2 + 12, ch - 29);

      // LOGGED tag after a saved throw
      const f = flashRef.current;
      if (f && Date.now() - f.at < FLASH_MS) {
        ctx.globalAlpha = Math.min(1, (FLASH_MS - (Date.now() - f.at)) / 500);
        ctx.font = "900 18px ui-sans-serif, system-ui, sans-serif";
        const text = `LOGGED · ${f.text}`;
        const w = ctx.measureText(text).width + 28;
        ctx.fillStyle = LIME;
        ctx.beginPath();
        ctx.roundRect((cw - w) / 2, 18, w, 38, 19);
        ctx.fill();
        ctx.fillStyle = INK;
        ctx.fillText(text, (cw - w) / 2 + 14, 37);
        ctx.globalAlpha = 1;
      }
    };
    raf = requestAnimationFrame(draw);

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      detector?.close();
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
