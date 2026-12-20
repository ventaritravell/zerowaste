/**
 * Keeps on-screen boxes steady between detections.
 *
 * The fast on-device detector says *where* things are many times a second; each detection is matched
 * to an existing track by overlap so the box keeps its identity (and its name). The drawn box glides
 * toward the newest position every screen frame instead of jumping, and survives a missed frame or two,
 * which is what stops the "tweaking". Gemini names a track once; the name then rides along with it.
 */

export type Box = { x: number; y: number; w: number; h: number };
export type FastDetection = Box & { label: string | null; score: number };
export type NamedBox = Box & { name: string; inCatalog: boolean; kg?: number | null };

export type Track = Box & {
  id: number;
  target: Box;
  /** what the fast detector calls it (a guess from ten foods), until Gemini names it */
  guess: string | null;
  score: number;
  name: string | null;
  inCatalog: boolean;
  /** Gemini's rough weight of what is in the box, for the live side readout */
  kg: number | null;
  /** true when only Gemini has seen it: no fast-detector box to follow */
  aiOnly: boolean;
  born: number;
  seen: number;
  /** velocity of the box centre in px/ms, used to keep it moving between detections */
  vx: number;
  vy: number;
  /** ms of prediction left before the box waits for the next detection */
  coast: number;
};

const KEEP_MS = 450; // how long a box survives without a fresh detection
const AI_ONLY_KEEP_MS = 2200; // Gemini-only boxes can't be followed, so they fade after a while
const GLIDE_MS = 28; // time constant of the glide: small = snappier
const NAME_AFTER_MS = 120;
const COAST_MS = 160; // never predict further than this past the last detection
const REMEMBER_MS = 1200; // how long a vanished box's name waits to be reclaimed // ignore one-frame blips before asking Gemini for a name
const MATCH_IOU = 0.2;

export function iou(a: Box, b: Box): number {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

const centreInside = (a: Box, b: Box) => {
  const cx = a.x + a.w / 2;
  const cy = a.y + a.h / 2;
  return cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h;
};

const FAST_MOVE_REACH = 1.6; // a box may jump this many of its own sizes between detections

/**
 * How well a new detection continues a track. Overlap wins; when a fast throw leaves no overlap,
 * a nearby box of similar size (and not a different food) still counts, scored below any overlap.
 */
function matchScore(t: Track, d: FastDetection): number {
  const o = iou(t.target, d);
  if (o >= MATCH_IOU) return o;
  if (t.guess && d.label && t.guess !== d.label) return 0;
  const size = Math.max(t.target.w, t.target.h, 1);
  const ratio = (d.w * d.h) / Math.max(1, t.target.w * t.target.h);
  if (ratio < 0.4 || ratio > 2.5) return 0;
  const dist = Math.hypot(d.x + d.w / 2 - (t.target.x + t.target.w / 2), d.y + d.h / 2 - (t.target.y + t.target.h / 2));
  const reach = 1 - dist / (FAST_MOVE_REACH * size);
  return reach > 0 ? reach * MATCH_IOU * 0.99 : 0;
}

export class Tracker {
  tracks: Track[] = [];
  /** how long a box survives without a fresh detection; raised on devices that detect less often */
  keepMs = KEEP_MS;
  /** how far ahead a box keeps moving after a detection; raised to the gap between detections */
  coastMs = COAST_MS;
  private nextId = 1;
  /** named boxes that vanished recently: a box reappearing nearby takes the name back */
  private recent: { box: Box; name: string; inCatalog: boolean; kg: number | null; gone: number }[] = [];

  /** Feed one frame of fast-detector boxes. */
  detect(dets: FastDetection[], now: number) {
    const free = new Set(this.tracks);
    for (const d of [...dets].sort((a, b) => b.score - a.score)) {
      let best: Track | null = null;
      let bestScore = 0;
      for (const t of free) {
        const s = matchScore(t, d);
        if (s > bestScore) [best, bestScore] = [t, s];
      }
      if (best) {
        free.delete(best);
        const since = now - best.seen;
        if (since > 0 && since < 300 && !best.aiOnly) {
          const vx = (d.x + d.w / 2 - (best.target.x + best.target.w / 2)) / since;
          const vy = (d.y + d.h / 2 - (best.target.y + best.target.h / 2)) / since;
          best.vx = best.vx * 0.4 + vx * 0.6;
          best.vy = best.vy * 0.4 + vy * 0.6;
        }
        best.coast = this.coastMs;
        best.target = { x: d.x, y: d.y, w: d.w, h: d.h };
        best.score = d.score;
        best.guess = d.label ?? best.guess;
        best.seen = now;
        best.aiOnly = false;
      } else {
        const back = this.reclaim(d, now);
        this.tracks.push(
          this.make(d, now, { guess: d.label, score: d.score, name: back?.name ?? null, inCatalog: back?.inCatalog ?? false, kg: back?.kg ?? null, aiOnly: false }),
        );
      }
    }
    this.prune(now);
  }

  /** Where every box is right now; pass it back to name() so a late answer matches the photo it was about. */
  snapshot(): Map<number, Box> {
    return new Map(this.tracks.map((t) => [t.id, { ...t.target }]));
  }

  /** Feed Gemini's named boxes (same pixel space). Names stick to the overlapping track. */
  name(items: NamedBox[], now: number, shot?: Map<number, Box>) {
    const free = new Set(this.tracks);
    for (const it of items) {
      let best: Track | null = null;
      let bestScore = 0;
      for (const t of free) {
        const was = shot?.get(t.id) ?? t.target;
        const s = Math.max(iou(was, it), centreInside(was, it) ? MATCH_IOU : 0);
        if (s > bestScore) [best, bestScore] = [t, s];
      }
      if (best && bestScore >= MATCH_IOU * 0.5) {
        free.delete(best);
        best.name = it.name;
        best.inCatalog = it.inCatalog;
        best.kg = it.kg ?? best.kg;
        if (best.aiOnly) {
          best.target = { x: it.x, y: it.y, w: it.w, h: it.h };
          best.seen = now;
        }
      } else {
        this.tracks.push(this.make(it, now, { guess: null, score: 1, name: it.name, inCatalog: it.inCatalog, kg: it.kg ?? null, aiOnly: true }));
      }
    }
  }

  /** Move every drawn box a little toward where it should be. dt in ms. */
  step(dt: number) {
    const k = 1 - Math.exp(-Math.max(0, dt) / GLIDE_MS);
    for (const t of this.tracks) {
      const ahead = Math.min(Math.max(0, dt), t.coast);
      if (ahead > 0) {
        t.target.x += t.vx * ahead;
        t.target.y += t.vy * ahead;
        t.coast -= ahead;
      }
      t.x += (t.target.x - t.x) * k;
      t.y += (t.target.y - t.y) * k;
      t.w += (t.target.w - t.w) * k;
      t.h += (t.target.h - t.h) * k;
    }
  }

  /** Tracks that have been around long enough and still have no Gemini name. */
  unnamed(now: number): Track[] {
    return this.tracks.filter((t) => !t.name && now - t.born >= NAME_AFTER_MS);
  }

  private make(b: Box, now: number, rest: Pick<Track, "guess" | "score" | "name" | "inCatalog" | "kg" | "aiOnly">): Track {
    const box = { x: b.x, y: b.y, w: b.w, h: b.h };
    return { id: this.nextId++, ...box, target: { ...box }, born: now, seen: now, vx: 0, vy: 0, coast: 0, ...rest };
  }

  private prune(now: number) {
    const keep: Track[] = [];
    for (const t of this.tracks) {
      if (now - t.seen <= (t.aiOnly ? Math.max(AI_ONLY_KEEP_MS, this.keepMs) : this.keepMs)) keep.push(t);
      else if (t.name) this.recent.push({ box: { ...t.target }, name: t.name, inCatalog: t.inCatalog, kg: t.kg, gone: now });
    }
    this.tracks = keep;
    this.recent = this.recent.filter((r) => now - r.gone <= REMEMBER_MS);
  }

  private reclaim(d: Box, now: number) {
    let best: (typeof this.recent)[number] | null = null;
    let bestReach = 0;
    for (const r of this.recent) {
      if (now - r.gone > REMEMBER_MS) continue;
      const size = Math.max(r.box.w, r.box.h, 1);
      const dist = Math.hypot(d.x + d.w / 2 - (r.box.x + r.box.w / 2), d.y + d.h / 2 - (r.box.y + r.box.h / 2));
      const reach = 1 - dist / (FAST_MOVE_REACH * size);
      if (reach > bestReach) [best, bestReach] = [r, reach];
    }
    if (best) this.recent = this.recent.filter((r) => r !== best);
    return best;
  }
}
