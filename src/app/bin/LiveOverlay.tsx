"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { ObjectDetector } from "@mediapipe/tasks-vision";
import { boxColor, coverTransform, fmtClock, foodLabel, FOOD_CATEGORIES, toScreenBox } from "./overlay";

// Pinned to the installed package version so the WASM matches the JS.
const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm";
const MODEL =
  "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite";
const FRAME_MS = 66; // ~15 detections a second is smooth and leaves the phone cool
const FLASH_MS = 2600;

export type Flash = { text: string; at: number };

/**
 * Draws live boxes over the bin camera with an on-device detector (no network per frame),
 * plus a REC clock, and a "LOGGED" tag when a throw has been saved.
 */
export function LiveOverlay({ videoRef, ready, flash }: { videoRef: RefObject<HTMLVideoElement | null>; ready: boolean; flash: Flash | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const flashRef = useRef<Flash | null>(flash);
  const [status, setStatus] = useState<"loading" | "on" | "off">("loading");

  useEffect(() => {
    flashRef.current = flash;
  }, [flash]);

  useEffect(() => {
    if (!ready) return;
    let detector: ObjectDetector | null = null;
    let raf = 0;
    let stopped = false;
    let lastRun = 0;
    let boxes: { x: number; y: number; w: number; h: number; label: string; score: number }[] = [];
    const started = performance.now();

    import("@mediapipe/tasks-vision")
      .then(async ({ FilesetResolver, ObjectDetector }) => {
        const files = await FilesetResolver.forVisionTasks(WASM);
        const make = (delegate: "GPU" | "CPU") =>
          ObjectDetector.createFromOptions(files, {
            baseOptions: { modelAssetPath: MODEL, delegate },
            runningMode: "VIDEO",
            scoreThreshold: 0.3,
            maxResults: 5,
            categoryAllowlist: FOOD_CATEGORIES,
          });
        return make("GPU").catch(() => make("CPU"));
      })
      .then((d) => {
        if (stopped) return d.close();
        detector = d;
        setStatus("on");
      })
      .catch(() => setStatus("off"));

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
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

      if (detector && now - lastRun >= FRAME_MS && v.readyState >= 2) {
        lastRun = now;
        const t = coverTransform(v.videoWidth, v.videoHeight, cw, ch);
        boxes = detector.detectForVideo(v, now).detections.flatMap((d) => {
          const cat = d.categories[0];
          const label = cat && foodLabel(cat.categoryName);
          return label && d.boundingBox ? [{ ...toScreenBox(d.boundingBox, t), label, score: cat.score }] : [];
        });
      }

      ctx.font = "700 13px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textBaseline = "middle";
      for (const b of boxes) {
        const color = boxColor(b.score);
        ctx.lineWidth = 3;
        ctx.strokeStyle = color;
        ctx.strokeRect(b.x, b.y, b.w, b.h);
        const text = `${b.label.toUpperCase()} ${Math.round(b.score * 100)}%`;
        const tw = ctx.measureText(text).width + 14;
        const ty = b.y > 24 ? b.y - 24 : b.y;
        ctx.fillStyle = color;
        ctx.fillRect(b.x - 1.5, ty, tw, 24);
        ctx.fillStyle = color === "#c5e81e" ? "#133311" : "#ffffff";
        ctx.fillText(text, b.x + 6, ty + 12);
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
        const a = Math.min(1, (FLASH_MS - (Date.now() - f.at)) / 500);
        ctx.globalAlpha = a;
        ctx.font = "900 18px ui-sans-serif, system-ui, sans-serif";
        const text = `LOGGED · ${f.text}`;
        const w = ctx.measureText(text).width + 28;
        ctx.fillStyle = "#c5e81e";
        ctx.beginPath();
        ctx.roundRect((cw - w) / 2, 18, w, 38, 19);
        ctx.fill();
        ctx.fillStyle = "#133311";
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

  return (
    <>
      <canvas ref={canvasRef} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />
      {ready && status !== "on" && (
        <span className="absolute right-3 top-3 rounded-full bg-black/60 px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-white/80">
          {status === "loading" ? "detector loading…" : "live boxes off"}
        </span>
      )}
    </>
  );
}
