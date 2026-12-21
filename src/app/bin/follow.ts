/**
 * Follows the food the AI named, on the device, many times a second.
 *
 * The AI takes a second or two to answer, and YOLO only knows ten foods (no peels, no cucumber), so
 * neither can keep a box on a moving hand. This does: from the photo the AI looked at it learns the
 * food's colours and look, then finds that patch again in each new frame. Recent frames are kept, so a late
 * answer is replayed from the moment its photo was taken and the box lands where the food is *now*.
 * All boxes are 0–1 fractions of the camera picture.
 */

export type Box = { x: number; y: number; w: number; h: number };
/** A small RGBA picture. t in ms. */
export type Frame = { w: number; h: number; data: Uint8ClampedArray; t: number };

/** Width of the small pictures followed in; height keeps the camera's shape. */
export const FOLLOW_W = 192;
const HISTORY_MS = 7000;
const GRID = 10; // the look is compared at GRID × GRID points
const REACH = 0.16; // how far (fraction of the width) food may move between two looks
const LOST_SCORE = 0.42; // of how well it matched at the start
const FOUND_AGAIN = 0.7;
const BINS = 512;
const CHANGED = 48; // summed over red, green and blue

const binOf = (d: Uint8ClampedArray, i: number) => ((d[i] >> 5) << 6) | ((d[i + 1] >> 5) << 3) | (d[i + 2] >> 5);

type Px = { x: number; y: number; w: number; h: number };
const toPx = (b: Box, f: Frame): Px => {
  const w = Math.max(6, Math.round(b.w * f.w));
  const h = Math.max(6, Math.round(b.h * f.h));
  return { x: Math.round((b.x + b.w / 2) * f.w - w / 2), y: Math.round((b.y + b.h / 2) * f.h - h / 2), w, h };
};

type Look = { weight: Float32Array; patch: Float32Array };

/** What sets the food apart: colours common inside the box and rare around it, and its rough picture. */
function learn(f: Frame, p: Px): Look {
  const inside = new Float32Array(BINS).fill(0.5);
  const around = new Float32Array(BINS).fill(0.5);
  let ni = BINS / 2;
  let na = BINS / 2;
  const mx = Math.round(p.w * 0.7);
  const my = Math.round(p.h * 0.7);
  for (let y = Math.max(0, p.y - my); y < Math.min(f.h, p.y + p.h + my); y++) {
    for (let x = Math.max(0, p.x - mx); x < Math.min(f.w, p.x + p.w + mx); x++) {
      const bin = binOf(f.data, (y * f.w + x) * 4);
      // the box's corners are mostly background: only its oval middle counts as food
      const u = (x - p.x - p.w / 2) / (p.w / 2);
      const v = (y - p.y - p.h / 2) / (p.h / 2);
      const r = u * u + v * v;
      if (r <= 0.8) {
        inside[bin]++;
        ni++;
      } else if (Math.abs(u) > 1.05 || Math.abs(v) > 1.05) {
        around[bin]++;
        na++;
      }
    }
  }
  const weight = new Float32Array(BINS);
  for (let i = 0; i < BINS; i++) weight[i] = Math.max(-1, Math.min(1, Math.log((inside[i] / ni) / (around[i] / na)) / 2));
  return { weight, patch: patchAt(f, p.x, p.y, p.w, p.h) };
}

function patchAt(f: Frame, px: number, py: number, w: number, h: number): Float32Array {
  const out = new Float32Array(GRID * GRID * 3);
  let k = 0;
  for (let j = 0; j < GRID; j++) {
    const y = Math.min(f.h - 1, Math.max(0, Math.round(py + ((j + 0.5) * h) / GRID)));
    for (let i = 0; i < GRID; i++) {
      const x = Math.min(f.w - 1, Math.max(0, Math.round(px + ((i + 0.5) * w) / GRID)));
      const o = (y * f.w + x) * 4;
      out[k++] = f.data[o];
      out[k++] = f.data[o + 1];
      out[k++] = f.data[o + 2];
    }
  }
  return out;
}

function likeness(f: Frame, px: number, py: number, w: number, h: number, patch: Float32Array): number {
  let diff = 0;
  let k = 0;
  for (let j = 0; j < GRID; j++) {
    const y = Math.min(f.h - 1, Math.max(0, Math.round(py + ((j + 0.5) * h) / GRID)));
    for (let i = 0; i < GRID; i++) {
      const x = Math.min(f.w - 1, Math.max(0, Math.round(px + ((i + 0.5) * w) / GRID)));
      const o = (y * f.w + x) * 4;
      diff += Math.abs(f.data[o] - patch[k]) + Math.abs(f.data[o + 1] - patch[k + 1]) + Math.abs(f.data[o + 2] - patch[k + 2]);
      k += 3;
    }
  }
  return Math.max(0, 1 - diff / (GRID * GRID * 3) / 60);
}

export class Follower {
  box: Box;
  /** ms of the last frame it was really found in */
  seen: number;
  /** centre speed, fractions of the picture per ms */
  vx = 0;
  vy = 0;
  lost = false;
  private look: Look;
  private first: Float32Array;
  private start: number;
  private at: number;
  /** the frame it was last found in: food can only have moved to a spot that changed since */
  private before: Frame;

  constructor(frame: Frame, box: Box) {
    this.box = { ...box };
    this.before = frame;
    this.seen = this.at = frame.t;
    const p = toPx(box, frame);
    this.look = learn(frame, p);
    this.first = this.look.patch;
    this.start = Math.max(0.25, this.best(frame, p, 0, 0).score);
  }

  /** Find it again in a newer frame. */
  update(f: Frame) {
    const dt = f.t - this.at;
    if (dt <= 0) return;
    this.at = f.t;
    const guess = { ...this.box, x: this.box.x + this.vx * Math.min(dt, 120), y: this.box.y + this.vy * Math.min(dt, 120) };
    const p = toPx(guess, f);
    const missing = f.t - this.seen;
    const reach = Math.round(f.w * Math.min(0.3, REACH + missing * 0.0002));
    const hit = this.best(f, p, reach, reach);
    // once lost, it takes a clearly better match to pick it up again: a similar-looking trouser leg is not it
    if (hit.score < this.start * (this.lost ? FOUND_AGAIN : LOST_SCORE)) {
      this.lost = true;
      this.vx *= 0.5;
      this.vy *= 0.5;
      return;
    }
    const x = (hit.x + p.w / 2) / f.w - this.box.w / 2;
    const y = (hit.y + p.h / 2) / f.h - this.box.h / 2;
    const gap = Math.max(1, f.t - this.seen);
    this.vx = this.vx * 0.4 + ((x - this.box.x) / gap) * 0.6;
    this.vy = this.vy * 0.4 + ((y - this.box.y) / gap) * 0.6;
    this.box.x = x;
    this.box.y = y;
    this.seen = f.t;
    this.lost = false;
    this.before = f;
    // let its look change slowly as the hand turns it, but only while the match is good
    if (hit.score > this.start * 0.75) {
      const now = patchAt(f, hit.x, hit.y, p.w, p.h);
      const next = new Float32Array(now.length);
      for (let i = 0; i < now.length; i++) next[i] = this.look.patch[i] * 0.85 + now[i] * 0.12 + this.first[i] * 0.03;
      this.look.patch = next;
    }
  }

  /** A fresh box for the same food (the AI looked again, or YOLO boxed it): start over from there. */
  correct(frame: Frame, box: Box) {
    const { vx, vy } = this;
    const fresh = new Follower(frame, box);
    Object.assign(this, fresh, { vx, vy });
  }

  private best(f: Frame, p: Px, rx: number, ry: number): { x: number; y: number; score: number } {
    // colour weights summed once over the search area, so any box in it costs four look-ups
    const x0 = Math.max(0, p.x - rx - p.w);
    const y0 = Math.max(0, p.y - ry - p.h);
    const x1 = Math.min(f.w, p.x + p.w * 2 + rx);
    const y1 = Math.min(f.h, p.y + p.h * 2 + ry);
    const W = x1 - x0;
    const H = y1 - y0;
    if (W <= 0 || H <= 0) return { x: p.x, y: p.y, score: 0 };
    const sum = new Float32Array((W + 1) * (H + 1));
    const moved = new Float32Array((W + 1) * (H + 1));
    const old = this.before.data;
    for (let y = 0; y < H; y++) {
      let row = 0;
      let rowMoved = 0;
      for (let x = 0; x < W; x++) {
        const i = ((y + y0) * f.w + x + x0) * 4;
        row += this.look.weight[binOf(f.data, i)];
        if (Math.abs(f.data[i] - old[i]) + Math.abs(f.data[i + 1] - old[i + 1]) + Math.abs(f.data[i + 2] - old[i + 2]) > CHANGED) rowMoved++;
        moved[(y + 1) * (W + 1) + x + 1] = moved[y * (W + 1) + x + 1] + rowMoved;
        sum[(y + 1) * (W + 1) + x + 1] = sum[y * (W + 1) + x + 1] + row;
      }
    }
    const area = (of: Float32Array, bx: number, by: number, w: number, h: number) => {
      const a = Math.min(W, Math.max(0, bx - x0));
      const b = Math.min(H, Math.max(0, by - y0));
      const c = Math.min(W, Math.max(0, bx + w - x0));
      const d = Math.min(H, Math.max(0, by + h - y0));
      return of[d * (W + 1) + c] - of[b * (W + 1) + c] - of[d * (W + 1) + a] + of[b * (W + 1) + a];
    };
    const last = toPx(this.box, f);
    const size = p.w * p.h;
    const scoreAt = (x: number, y: number) => {
      const colour = Math.max(0, area(sum, x, y, p.w, p.h) / size);
      // the part of this spot the food didn't already cover must look different from before
      const kept = Math.max(0, p.w - Math.abs(x - last.x)) * Math.max(0, p.h - Math.abs(y - last.y));
      const fresh = size - kept;
      const still = fresh > size * 0.15 ? Math.max(0, 1 - area(moved, x, y, p.w, p.h) / (fresh * 0.5)) : 0;
      const far = Math.hypot(x - p.x, y - p.y) / Math.max(1, f.w * REACH);
      return colour * 0.6 + likeness(f, x, y, p.w, p.h, this.look.patch) * 0.4 - far * 0.08 - still * 0.6;
    };
    const top = { x: p.x, y: p.y, score: scoreAt(p.x, p.y) };
    const look = (x: number, y: number) => {
      // food may be half out of the picture, not more
      if (x + p.w / 2 < 0 || x + p.w / 2 > f.w || y + p.h / 2 < 0 || y + p.h / 2 > f.h) return;
      const score = scoreAt(x, y);
      if (score > top.score) Object.assign(top, { x, y, score });
    };
    for (let dy = -ry; dy <= ry; dy += 3) for (let dx = -rx; dx <= rx; dx += 3) look(p.x + dx, p.y + dy);
    const { x, y } = top;
    if (rx) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) look(x + dx, y + dy);
    return top;
  }
}

/** Mean colour change (0–255) in the oval middle of a box between two frames. */
export function changeIn(a: Frame, b: Frame, box: Box): number {
  const p = toPx(box, a);
  let diff = 0;
  let n = 0;
  for (let y = Math.max(0, p.y); y < Math.min(a.h, p.y + p.h); y++) {
    for (let x = Math.max(0, p.x); x < Math.min(a.w, p.x + p.w); x++) {
      const u = (x - p.x - p.w / 2) / (p.w / 2);
      const v = (y - p.y - p.h / 2) / (p.h / 2);
      if (u * u + v * v > 0.6) continue;
      const i = (y * a.w + x) * 4;
      diff += Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
      n += 3;
    }
  }
  return n ? diff / n : 0;
}

/** The last few seconds of small frames, to catch a late answer up with the present. */
export class History {
  frames: Frame[] = [];
  push(f: Frame) {
    this.frames.push(f);
    while (this.frames.length && f.t - this.frames[0].t > HISTORY_MS) this.frames.shift();
  }
  /** Index of the frame closest to a moment. */
  near(t: number): number {
    let best = -1;
    for (let i = 0; i < this.frames.length; i++) if (best < 0 || Math.abs(this.frames[i].t - t) < Math.abs(this.frames[best].t - t)) best = i;
    return best;
  }
}
