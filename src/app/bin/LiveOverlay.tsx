"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { fmtKg } from "@/domain/format";
import { co2eOf } from "@/domain/metrics";
import { FOLLOW_W, type Box } from "./follow";
import { closeUpRect, coverTransform, toScreenBox } from "./overlay";
import { BinWatch, LookBudget, binZone, motionIn, type SeenFood, type Throw } from "./watch";
import type { YoloBox } from "./yolo";

const FOLLOW_MS = 33; // how often every box is found again
const YOLO_GAP_MS = 120; // YOLO only spots new food; following is done by the Follower
const NEW_LOOK_MS = 1200; // something moves and nothing is named yet
const NEW_FOOD_MS = 500; // a new food nobody has named yet: ask almost at once
const STILL_MS = 300; // the movement stopped this long ago: the throw is over, look into the bin
const RELOOK_MS = 4500; // named food still moving: check the name again now and then
const THROW_LOOK_MS = 500; // food vanished at the bin: look at once
const SLOW_LOOK_MS = 2200;
const MOVING_PART = 0.012; // this part of the picture must change to count as movement
const GLIDE_MS = 25;
const SCAN = "#8f97ff";
const INK = "#0b0d12";
/** Frames go to YOLO at this width: it works at 640 px anyway, and a smaller picture moves faster. */
const YOLO_FRAME_W = 640;
const MAX_CARDS = 4;
const MAX_PHOTOS = 8;

export type LiveItem = { id: number; n: number; name: string; kg: number | null; inCatalog: boolean };
/** A throw to log: what the live view saw, with a photo of the food while it was still in the hand. */
export type LoggedThrow = { photo: string; seen: { item: string; kg: number | null; confidence: number; spoiled: boolean }[] };

function snap(v: HTMLVideoElement) {
  // big enough for Gemini to tell a lemon from an orange
  const scale = Math.min(1, 768 / v.videoWidth);
  const c = document.createElement("canvas");
  c.width = Math.round(v.videoWidth * scale);
  c.height = Math.round(v.videoHeight * scale);
  c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
  return c;
}

const CLOSE_PX = 448;

/**
 * A sharp close-up of the food the view is following, cut from the camera's full-size picture (the
 * whole frame goes to the AI at 768 px wide, where a kiwi is a 60 px blob). Prefers a food nobody has
 * named yet, then one on the move, then the biggest. None unless the follower found it in the last few
 * frames: a box left behind by a fast throw shows only the table.
 */
const CLOSE_FRESH_MS = 150;
function closeUpOf(v: HTMLVideoElement, now: number, foods: { name: string | null; follower: { box: Box; lost: boolean; seen: number; vx: number; vy: number } }[]) {
  const live = foods.filter((f) => !f.follower.lost && now - f.follower.seen < CLOSE_FRESH_MS);
  const area = (f: (typeof live)[number]) => f.follower.box.w * f.follower.box.h;
  const target =
    live.find((f) => !f.name) ??
    live.filter((f) => Math.hypot(f.follower.vx, f.follower.vy) > 0.00002).sort((a, b) => area(b) - area(a))[0] ??
    live.sort((a, b) => area(b) - area(a))[0];
  if (!target || !v.videoWidth) return undefined;
  const r = closeUpRect(target.follower.box, v.videoWidth, v.videoHeight, target.follower);
  const c = document.createElement("canvas");
  c.width = c.height = Math.min(CLOSE_PX, r.w);
  c.getContext("2d")!.drawImage(v, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
  return {
    image: c.toDataURL("image/jpeg", 0.8),
    box: { x: r.x / v.videoWidth, y: r.y / v.videoHeight, w: r.w / v.videoWidth, h: r.h / v.videoHeight },
  };
}

/** The food cut out of its photo, with some room around it. */
function thumbOf(photo: HTMLCanvasElement, b: Box) {
  const side = Math.min(photo.height, Math.max(b.w * photo.width, b.h * photo.height, 60) * 1.5);
  const x = Math.min(photo.width - side, Math.max(0, (b.x + b.w / 2) * photo.width - side / 2));
  const y = Math.min(photo.height - side, Math.max(0, (b.y + b.h / 2) * photo.height - side / 2));
  const c = document.createElement("canvas");
  c.width = c.height = Math.round(Math.min(320, side));
  c.getContext("2d")!.drawImage(photo, x, y, side, side, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.7);
}

/**
 * Live boxes over the bin camera, and the throws they lead to. Gemini names each food and finds the bin;
 * a Follower keeps the box on the food at every frame; YOLO11n (in a worker) spots the foods it knows
 * before Gemini answers. When a followed food vanishes at the bin, onThrow gets it to log.
 */
export function LiveOverlay({
  videoRef,
  ready,
  onThrow,
  fit = "cover",
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  ready: boolean;
  onThrow?: (t: LoggedThrow) => void;
  /** how the video is shown: "contain" for a phone's picture, shown whole */
  fit?: "cover" | "contain";
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fitRef = useRef(fit);
  useEffect(() => {
    fitRef.current = fit;
  }, [fit]);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [live, setLive] = useState<LiveItem[]>([]);
  const onThrowRef = useRef(onThrow);
  useEffect(() => {
    onThrowRef.current = onThrow;
  }, [onThrow]);

  useEffect(() => {
    if (!ready) return;
    let raf = 0;
    let stopped = false;
    let last = performance.now();
    let lastFollow = 0;
    let yoloReady = false;
    let yoloBusy = false;
    let lastYolo = 0;
    let yoloShot = { t: 0, w: 1, h: 1 };
    let asking = 0; // looks still waiting for an answer
    let lastAsk = -Infinity;
    let lastMove = -Infinity;
    let answered = false;
    let noBin = 0;
    let liveKey = "";
    const watch = new BinWatch();
    const budget = new LookBudget();
    const photos = new Map<number, HTMLCanvasElement>(); // by the time each was taken
    const drawn = new Map<number, Box>(); // where each box is on screen, gliding to where the food is
    const small = document.createElement("canvas");
    const sctx = small.getContext("2d", { willReadFrequently: true })!;
    // box labels in the same robot type as the throw readout
    const robot = getComputedStyle(document.documentElement).getPropertyValue("--font-plex-mono").trim() || "ui-monospace, monospace";

    // classic worker: Turbopack bundles workers with importScripts, which module workers refuse
    const worker = new Worker(new URL("./yolo.worker.ts", import.meta.url));
    worker.onmessage = (e: MessageEvent<{ type: "ready" | "error" | "boxes"; boxes?: YoloBox[]; backend?: string; ms?: number; message?: string }>) => {
      if (stopped) return;
      const m = e.data;
      // for checking on a phone: <canvas data-yolo="webgpu · 38 ms · 2 boxes">
      const c = canvasRef.current;
      if (m.type === "ready") {
        yoloReady = true;
        if (c) c.dataset.yolo = c.dataset.backend = m.backend!;
      } else if (m.type === "error") {
        yoloBusy = false;
        if (c) c.dataset.yoloError = m.message!.slice(0, 200);
      } else {
        yoloBusy = false;
        if (c) c.dataset.yolo = `${c.dataset.backend ?? ""} · ${m.ms} ms · ${m.boxes!.length} boxes`;
        const { t, w, h } = yoloShot;
        watch.spot(m.boxes!.map((b) => ({ x: b.x / w, y: b.y / h, w: b.w / w, h: b.h / h, label: b.label, score: b.score })), t);
      }
    };
    worker.onerror = (e) => {
      if (canvasRef.current) canvasRef.current.dataset.yoloError = String(e.message || "worker failed to start");
    };

    async function ask(v: HTMLVideoElement, now: number) {
      asking++;
      const moved = lastMove > lastAsk;
      lastAsk = now;
      budget.spend(now);
      const photo = snap(v);
      const closeUp = closeUpOf(v, now, watch.foods);
      photos.set(now, photo);
      // keep the photos that name a food still on screen; let the oldest others go
      const inUse = new Set(watch.foods.map((f) => f.shotAt));
      for (const t of photos.keys()) {
        if (photos.size <= MAX_PHOTOS) break;
        if (!inUse.has(t)) photos.delete(t);
      }
      try {
        const res = await fetch("/api/identify", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ image: photo.toDataURL("image/jpeg", 0.75), closeUp }),
        });
        const body = (await res.json().catch(() => ({}))) as { items?: SeenFood[]; bin?: Box | null; retryAfterMs?: number | null };
        if (stopped) return;
        if (!res.ok || !body.items) {
          // a wait to sit out means over Google's per-minute limit: learn it, so a burst doesn't hit it again
          budget.block(performance.now() + (body.retryAfterMs ?? 1500), body.retryAfterMs != null);
          return;
        }
        watch.answer(body.items, body.bin ?? null, now, moved);
        answered = true;
        noBin = body.bin ? 0 : noBin + 1;
      } catch {
        budget.block(performance.now() + 2000);
      } finally {
        asking--;
      }
    }

    function log(t: Throw) {
      const photo = photos.get(t.shotAt);
      if (!photo || !onThrowRef.current) return;
      onThrowRef.current({ photo: thumbOf(photo, t.box), seen: [{ item: t.name, kg: t.kg, confidence: t.confidence, spoiled: t.spoiled }] });
    }

    function look(v: HTMLVideoElement, now: number) {
      small.width = FOLLOW_W;
      small.height = Math.round((FOLLOW_W * v.videoHeight) / v.videoWidth);
      sctx.drawImage(v, 0, 0, small.width, small.height);
      const frame = { w: small.width, h: small.height, data: sctx.getImageData(0, 0, small.width, small.height).data, t: now };
      const old = watch.history.frames.at(-6); // ~0.2 s ago
      // only movement at the bin wakes the AI: a cook walking past at the side costs nothing
      if (old && motionIn(frame, old, watch.bin && binZone(watch.bin)) > MOVING_PART) lastMove = now;
      watch.frame(frame);
      for (const t of watch.thrown(now)) log(t);
    }

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const dt = now - last;
      last = now;
      const v = videoRef.current;
      const c = canvasRef.current;
      if (!v || !c || !v.videoWidth || v.readyState < 2) return;

      if (now - lastFollow >= FOLLOW_MS - 4) {
        lastFollow = now;
        look(v, now);
      }

      const moving = now - lastMove < 700;
      if (yoloReady && !yoloBusy && moving && now - lastYolo > YOLO_GAP_MS) {
        yoloBusy = true;
        lastYolo = now;
        const w = Math.min(YOLO_FRAME_W, v.videoWidth);
        const h = Math.round((v.videoHeight * w) / v.videoWidth);
        yoloShot = { t: now, w, h };
        createImageBitmap(v, { resizeWidth: w, resizeHeight: h, resizeQuality: "low" })
          .then((bitmap) => worker.postMessage({ type: "frame", bitmap }, [bitmap]))
          .catch(() => {
            yoloBusy = false;
          });
      }

      // A throw in one go is caught by this look: once the movement stops, see what now lies in the bin.
      // It may go while a look from mid-throw is still waiting; that one saw a blur anyway.
      const settled = lastMove > lastAsk && now - lastMove > STILL_MS;
      // one look at a time, but a slow answer doesn't hold up the next food or the look after a throw
      if (asking === 0 || (asking === 1 && (settled || now - lastAsk > SLOW_LOOK_MS))) {
        const unnamed = watch.foods.some((f) => !f.name);
        // is the movement a food we already know, or something new next to it?
        const known = watch.foods.some((f) => f.name && !f.follower.lost && Math.hypot(f.follower.vx, f.follower.vy) > 0.00002);
        const go = watch.unsure
          ? budget.allow(now, THROW_LOOK_MS, true)
          : !answered
            ? budget.allow(now, 1000)
            : settled
              ? budget.allow(now, STILL_MS, false, true)
              : unnamed
                ? budget.allow(now, NEW_FOOD_MS, false, true)
                : moving && budget.allow(now, known ? RELOOK_MS : NEW_LOOK_MS);
        if (go) void ask(v, now);
      }

      const dpr = window.devicePixelRatio || 1;
      const cw = c.clientWidth;
      const ch = c.clientHeight;
      if (c.width !== Math.round(cw * dpr)) c.width = Math.round(cw * dpr);
      if (c.height !== Math.round(ch * dpr)) c.height = Math.round(ch * dpr);
      const ctx = c.getContext("2d")!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      const view = coverTransform(v.videoWidth, v.videoHeight, cw, ch, fitRef.current);
      const onScreen = (b: Box) =>
        toScreenBox({ originX: b.x * v.videoWidth, originY: b.y * v.videoHeight, width: b.w * v.videoWidth, height: b.h * v.videoHeight }, view);

      // numbered left to right, so a box and its card share a number
      const named = watch.foods.filter((f) => f.name).sort((a, b) => a.follower.box.x - b.follower.box.x);
      const numberOf = new Map(named.map((f, i) => [f.id, i + 1]));
      const items: LiveItem[] = named.slice(0, MAX_CARDS).map((f, i) => ({ id: f.id, n: i + 1, name: f.name!, kg: f.kg, inCatalog: f.inCatalog }));
      const wait = budget.waitMs(now);
      const note =
        wait > 3000 ? `AI limit reached · back in ${Math.ceil(wait / 1000)} s` : !answered ? "looking…" : noBin >= 3 ? "no bin in view · point the camera at the bin" : null;
      const key = `${note}|${items.map((i) => `${i.n}:${i.name}:${i.kg}:${i.inCatalog}`).join("|")}`;
      if (key !== liveKey) {
        liveKey = key;
        setLive(items);
        setAiNote(note);
      }

      for (const id of drawn.keys()) if (!watch.foods.some((f) => f.id === id)) drawn.delete(id);
      const k = 1 - Math.exp(-dt / GLIDE_MS);
      ctx.textBaseline = "middle";
      for (const f of watch.foods) {
        const to = onScreen(f.follower.box);
        const b = drawn.get(f.id) ?? { ...to };
        b.x += (to.x - b.x) * k;
        b.y += (to.y - b.y) * k;
        b.w += (to.w - b.w) * k;
        b.h += (to.h - b.h) * k;
        drawn.set(f.id, b);
        ctx.globalAlpha = f.follower.lost ? 0.4 : 1;
        const text = f.name ? `${numberOf.get(f.id)} · ${f.name.toLowerCase()}${f.kg ? ` · ≈${fmtKg(f.kg)}` : ""}` : "scanning…";
        if (f.name) {
          // corner brackets, like the boxes on the presentation page
          const len = Math.max(10, Math.min(28, b.w / 4, b.h / 4));
          ctx.lineWidth = 3;
          ctx.strokeStyle = SCAN;
          ctx.beginPath();
          for (const [cx, cy, dx, dy] of [
            [b.x, b.y, 1, 1],
            [b.x + b.w, b.y, -1, 1],
            [b.x, b.y + b.h, 1, -1],
            [b.x + b.w, b.y + b.h, -1, -1],
          ]) {
            ctx.moveTo(cx + dx * len, cy);
            ctx.lineTo(cx, cy);
            ctx.lineTo(cx, cy + dy * len);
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
        ctx.fillStyle = f.name ? "rgba(255,255,255,0.94)" : "rgba(11,12,16,0.7)";
        ctx.beginPath();
        ctx.roundRect(b.x, ty, tw, 26, 5);
        ctx.fill();
        ctx.fillStyle = f.name ? INK : "rgba(255,255,255,0.85)";
        ctx.fillText(text, b.x + 9, ty + 13);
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

  return (
    <>
      <canvas ref={canvasRef} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />
      {ready && live.length > 0 && <LiveCards items={live} />}
      {ready && aiNote && (
        <span className="absolute top-20 left-8 rounded-full bg-black/60 px-3 py-1 font-mono text-[11px] tracking-wider text-white/80 uppercase sm:left-10">
          {aiNote}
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
          className="print-in rounded-[14px] scan-glass px-3.5 py-2.5 font-mono text-[12px] leading-relaxed"
        >
          <p className="mb-0.5 flex items-center justify-between text-[11px] text-[#c3c9ff]">
            <span>zwk-vision · #{it.n}</span>
            <span className="rec-blink" aria-hidden>
              █
            </span>
          </p>
          <p className="truncate">
            <span className="text-white/80">ITEM.... </span>
            {it.name}
          </p>
          <p>
            <span className="text-white/80">WEIGHT.. </span>
            {it.kg ? `≈ ${fmtKg(it.kg)}` : "weighing…"}
          </p>
          {it.kg ? (
            <p>
              <span className="text-white/80">CO2E.... </span>≈ {fmtKg(co2eOf(it.kg))}
            </p>
          ) : null}
          <p className={it.inCatalog ? "text-[#7dffb0]" : "text-white/80"}>{it.inCatalog ? "✓ on your stock list" : "not on your stock list"}</p>
        </div>
      ))}
    </div>
  );
}
