/**
 * Decides what is being thrown away, and when it went in.
 *
 * The AI says what each food is and where the bin is; a Follower keeps every food boxed on the device.
 * Food that was moving and then vanishes at the bin is a throw. The next AI look can still take it back
 * ("no, it's in the hand"); if none comes in time (slow, or out of quota) the throw counts anyway.
 */
import { Follower, History, changeIn, type Box, type Frame } from "./follow";

export type SeenFood = Box & { name: string; inCatalog: boolean; kg: number | null; confidence: number; inBin: boolean; spoiled: boolean };
export type Food = {
  id: number;
  /** null until the AI has named it */
  name: string | null;
  inCatalog: boolean;
  kg: number | null;
  confidence: number;
  spoiled: boolean;
  follower: Follower;
  /** the photo time its name came from, for the thumbnail */
  shotAt: number;
  shotBox: Box;
};
export type Throw = { name: string; kg: number | null; confidence: number; spoiled: boolean; shotAt: number; box: Box };

type Tracked = Food & { guessed: boolean; votes: Map<string, { score: number; seen: SeenFood }>; trail: { t: number; box: Box }[]; from: Box; born: number; checked: number; misses: number };
type Pending = { food: Tracked; at: number; confirmed: boolean };

const GONE_MS = 380; // unseen this long = no longer in the hand
const CONFIRM_MS = 2600; // how long a throw waits for the AI's second look
const REJECT_MS = 3000; // don't re-box a spot the AI just said isn't food
const CHECK_MS = 200; // how often a box is checked for having slid onto the floor
const SAME = 9; // colour change below this = the spot looks as it did before the food came
const MOVED = 0.03; // food in a hand moves at least this much; food lying in the bin doesn't
const ONE_THROW_MS = 4500; // the same kind of food gone into the bin again this soon is the same throw
const SAME_THROW_MS = 10_000; // a throw followed in the hand and one seen in the bin this close are one food
const LANDED = 18; // a spot in the bin changed this much since the last look: something new landed there
/** YOLO this sure of one of its foods names the box at once, before (or without) an AI look */
const YOLO_NAME_SCORE = 0.3;
/** one piece of each food YOLO knows */
const YOLO_KG: Record<string, number> = { banana: 0.12, apple: 0.18, orange: 0.2, broccoli: 0.3, carrot: 0.07, sandwich: 0.2, "hot dog": 0.1, pizza: 0.3, donut: 0.06, cake: 0.1 };
export type SpotBox = Box & { label?: string; score?: number };

const centre = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const dist = (a: Box, b: Box) => Math.hypot(centre(a).x - centre(b).x, centre(a).y - centre(b).y);

export function overlap(a: Box, b: Box): number {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return (w * h) / (a.w * a.h + b.w * b.h - w * h || 1);
}

/** "Bananas", "Banana peel" → "banana": the same fruit, however the AI words it this time. */
export function family(name: string): string {
  const stem = name.toLowerCase().trim().replace(/\s+(peels?|rinds?|cores?|pits?|stones?|husks?|skins?|stems?|tops?|slices?|halves|half)$/, "");
  return stem.replace(/ies$/, "y").replace(/oes$/, "o").replace(/(?<=[^s])s$/, "");
}

/**
 * Where a throw can happen: the bin and the space above it that food falls or is carried through (the
 * same reach atBin uses), clipped to the picture. Only movement here is worth an AI look.
 */
export function binZone(bin: Box): Box {
  const x0 = Math.max(0, bin.x - bin.w * 0.3);
  const x1 = Math.min(1, bin.x + bin.w * 1.3);
  const y0 = Math.max(0, bin.y - Math.max(0.25, bin.h * 0.6));
  const y1 = Math.min(1, bin.y + bin.h);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** The part of zone (the whole picture when null) whose colour changed between two frames. */
export function motionIn(a: Frame, b: Frame, zone: Box | null): number {
  if (a.data.length !== b.data.length) return 0;
  const z = zone ?? { x: 0, y: 0, w: 1, h: 1 };
  const x0 = Math.floor(z.x * a.w), x1 = Math.ceil((z.x + z.w) * a.w);
  const y0 = Math.floor(z.y * a.h), y1 = Math.ceil((z.y + z.h) * a.h);
  let n = 0;
  let all = 0;
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      const i = (y * a.w + x) * 4 + 1;
      all++;
      if (Math.abs(a.data[i] - b.data[i]) > 22) n++;
    }
  }
  return all ? n / all : 0;
}

/** Is this at the bin's mouth, or about to be? Generous above it: food is let go over the bin and falls. */
export function atBin(b: Box, bin: Box, vx = 0, vy = 0): boolean {
  const c = centre(b);
  const inside = (x: number, y: number) =>
    x > bin.x - bin.w * 0.3 && x < bin.x + bin.w * 1.3 && y > bin.y - Math.max(0.25, bin.h * 0.6) && y < bin.y + bin.h;
  return inside(c.x, c.y) || inside(c.x + vx * 250, c.y + vy * 250);
}

/** Deep enough in the bin's box to be lying in it, whatever the AI ticked. */
const deepIn = (b: Box, bin: Box | null) => {
  if (!bin) return false;
  const c = centre(b);
  return c.x > bin.x && c.x < bin.x + bin.w && c.y > bin.y + bin.h * 0.35 && c.y < bin.y + bin.h;
};

export class BinWatch {
  foods: Tracked[] = [];
  bin: Box | null = null;
  history = new History();
  private pending: Pending[] = [];
  private known: Set<string> | null = null; // what already lies in the bin; null before the first look
  private noBin = 0;
  private nextId = 1;
  private rejected: { box: Box; until: number }[] = [];
  /** when each kind of food last went into the bin, so one throw is never logged twice */
  private wentIn = new Map<string, number>();
  /** the scene with no food held, from the last photo the AI found none in */
  private empty: Frame | null = null;

  /** Food that just vanished at the bin and waits for a second look. */
  get unsure() {
    return this.pending.length > 0;
  }

  /** Feed every small camera frame. */
  frame(f: Frame) {
    this.history.push(f);
    const keep: Tracked[] = [];
    for (const food of this.foods) {
      food.follower.update(f);
      if (this.record(food, f.t)) keep.push(food);
    }
    this.foods = keep;
  }

  /** YOLO boxed one of the few foods it knows: follow it until the AI names it, or tighten a box we have. */
  spot(boxes: SpotBox[], t: number) {
    const i = this.history.near(t);
    if (i < 0) return;
    for (const b of boxes) {
      if (this.rejected.some((r) => r.until > t && overlap(r.box, b) > 0.3)) continue;
      const mine = this.foods.find((f) => overlap(f.follower.box, b) > 0.35 || dist(f.follower.box, b) < Math.max(b.w, b.h) * 0.5);
      if (mine) {
        // only when it is plainly the same thing seen better, and not at every frame
        const o = overlap(mine.follower.box, b);
        if (o > 0.35 && o < 0.7) this.restart(mine, i, b);
        this.guess(mine, b, t);
      } else {
        const added = this.add(i, b, null);
        if (added) this.guess(added, b, t);
      }
    }
  }

  /** The AI's answer about the photo taken at shotAt. moved: something moved since the look before. */
  answer(seen: SeenFood[], bin: Box | null, shotAt: number, moved: boolean) {
    if (bin) [this.bin, this.noBin] = [bin, 0];
    else if (++this.noBin >= 3) this.bin = null;
    const i = this.history.near(shotAt);
    if (i < 0) return;

    // one box per food: the AI sometimes lists the same bunch twice
    const held: SeenFood[] = [];
    for (const s of seen.filter((x) => !x.inBin)) {
      if (!held.some((h) => family(h.name) === family(s.name) && overlap(h, s) > 0.35)) held.push(s);
    }
    if (!held.length) this.empty = this.history.frames[i];
    const lying = seen.filter((x) => x.inBin);

    const free = new Set(this.foods);
    // one food in the photo and one named food followed: the same food, even when this look names it
    // differently (an avocado on the first look, a cucumber on the next) and its box is a little ahead
    const lone = held.length === 1 && this.foods.filter((f) => f.name).length === 1;
    for (const s of held) {
      let best: Tracked | null = null;
      let bestD = Infinity;
      for (const f of free) {
        const d = dist(this.whereAt(f, shotAt), s);
        const same = f.name !== null && (lone || f.guessed || family(f.name) === family(s.name));
        if (d < bestD && d < Math.max(s.w, s.h, 0.08) * (same ? 1.8 : 0.8)) [best, bestD] = [f, d];
      }
      if (best) {
        free.delete(best);
        this.vote(best, s, shotAt);
        best.misses = 0;
        this.restart(best, i, s);
        continue;
      }
      // we thought it was thrown, but this photo is from after that and it is still in the hand
      const back = this.pending.findIndex((p) => shotAt > p.at && family(p.food.name!) === family(s.name));
      if (back >= 0 && deepIn(s, this.bin)) continue; // it is in the bin: that settles the throw
      if (back >= 0) {
        const [{ food }] = this.pending.splice(back, 1);
        this.vote(food, s, shotAt);
        this.foods.push(food);
        this.restart(food, i, s);
        continue;
      }
      this.add(i, s, s, shotAt);
    }

    // boxes the AI looked at and didn't call food
    this.foods = this.foods.filter((f) => {
      if (f.name || f.born > shotAt) return true;
      this.rejected.push({ box: f.follower.box, until: shotAt + REJECT_MS });
      return false;
    });

    // named food this photo should show but doesn't: gone. If it had been at the bin, that is where it went
    for (const f of free) {
      if (!f.name || f.born >= shotAt || !this.foods.includes(f) || ++f.misses < 2) continue;
      this.foods = this.foods.filter((x) => x !== f);
      const bin = this.bin;
      const moved = f.trail.some((p) => dist(p.box, f.from) > MOVED);
      if (bin && moved && f.trail.some((p) => atBin(p.box, bin))) this.pending.push({ food: f, at: shotAt, confirmed: true });
    }

    for (const p of this.pending) if (shotAt > p.at) p.confirmed = true;

    const now = new Set(lying.map((s) => family(s.name)));
    const [before, beforeShot] = [this.binFrame, this.binShot];
    const frame = this.history.frames[i];
    const newest = shotAt > beforeShot; // an older look answering late says nothing new about the bin
    if (newest) [this.binFrame, this.binShot] = [frame, shotAt];
    if (this.known && moved && newest && !this.pending.length) {
      // Thrown in one go, never named in the hand: in a shift nobody stops to show the food. It lies on
      // top of the bin now, still and sharp. New if this kind of food wasn't in the bin, or if the spot
      // where it lies looks different from the last look (a second banana on the first).
      for (const s of lying) {
        const fam = family(s.name);
        if (this.foods.some((f) => f.name && family(f.name) === fam)) continue; // still being followed
        const landed = !!before && before.data.length === frame.data.length && changeIn(frame, before, s) >= LANDED;
        if (this.known.has(fam) && !landed) continue;
        if ((this.wentIn.get(fam) ?? -Infinity) > beforeShot) continue; // a followed throw already explains it
        this.known.add(fam);
        if (this.explained("follow", shotAt)) continue; // the food just followed in, renamed
        this.quick.push({ name: s.name, kg: s.kg, confidence: s.confidence, spoiled: s.spoiled, shotAt, box: s });
      }
    }
    this.known = new Set([...(this.known ?? []), ...now]);
  }
  private quick: Throw[] = [];
  /**
   * Throws logged lately, and how: followed in the hand, or seen lying in the bin. One food can be both,
   * often under two names (an orange, then "mandarin" once it lies in the bin), so each kind of
   * sighting can account for one of the other kind.
   */
  private recent: { at: number; by: "follow" | "bin"; used: boolean }[] = [];
  private explained(by: "follow" | "bin", at: number): boolean {
    this.recent = this.recent.filter((r) => Math.abs(at - r.at) < 3 * SAME_THROW_MS);
    const r = this.recent.find((x) => x.by === by && !x.used && Math.abs(at - x.at) < SAME_THROW_MS);
    if (r) r.used = true;
    return !!r;
  }
  /** the frame and time of the last look, to see what is new in the bin since */
  private binFrame: Frame | null = null;
  private binShot = -Infinity;

  /** Throws that are now certain (or have waited long enough). Each is returned once. */
  thrown(now: number): Throw[] {
    const out: Throw[] = [];
    // The same food can be followed twice (the AI boxed it twice, or a box lost it and a new one picked it
    // up), or seen again for a moment as it falls. Each kind of food counts once per throw.
    const once = (t: Throw, at: number) => {
      const fam = family(t.name);
      const last = this.wentIn.get(fam);
      this.wentIn.set(fam, Math.max(last ?? -Infinity, at));
      if (last === undefined || Math.abs(at - last) >= ONE_THROW_MS) out.push(t);
    };
    // seen landing in the bin: each one is its own throw, even right after the same food
    for (const t of this.quick.splice(0)) {
      const fam = family(t.name);
      this.wentIn.set(fam, Math.max(this.wentIn.get(fam) ?? -Infinity, t.shotAt));
      out.push(t);
      this.recent.push({ at: t.shotAt, by: "bin", used: false });
    }
    this.pending = this.pending.filter((p) => {
      if (!p.confirmed && now - p.at < CONFIRM_MS) return true;
      const { name, kg, confidence, spoiled, shotAt, shotBox } = p.food;
      (this.known ??= new Set()).add(family(name!));
      if (this.explained("bin", p.at)) return false; // already logged from the look into the bin
      const n = out.length;
      once({ name: name!, kg, confidence, spoiled, shotAt, box: shotBox }, p.at);
      if (out.length > n) this.recent.push({ at: p.at, by: "follow", used: false });
      return false;
    });
    return out;
  }

  /** Notes where a food is now. False once it is gone, which at the bin means thrown. */
  private record(food: Tracked, t: number): boolean {
    const f = food.follower;
    if (!f.lost) {
      food.trail.push({ t, box: { ...f.box } });
      if (food.trail.length > 300) food.trail.shift();
    }
    if (t - food.checked >= CHECK_MS) {
      food.checked = t;
      this.unslide(food);
    }
    if (t - f.seen < GONE_MS) return true;
    const moved = food.trail.some((p) => dist(p.box, food.from) > MOVED);
    if (food.name && this.bin && moved && atBin(f.box, this.bin, f.vx, f.vy)) this.pending.push({ food, at: f.seen, confirmed: false });
    return false;
  }

  /**
   * A box can slide off the food onto a floor tile of the same colour. The camera stands still, so a spot
   * that looks just as it did while the food was elsewhere holds no food: go back to the last real place.
   */
  private unslide(food: Tracked) {
    const now = this.history.frames[this.history.near(food.trail.at(-1)?.t ?? 0)];
    const here = food.trail.at(-1)?.box;
    if (!now || !here) return;
    const size = Math.max(here.w, here.h);
    const bare = (at: { t: number; box: Box }) => {
      const a = this.history.frames[this.history.near(at.t)];
      if (this.empty && this.empty.data.length === a.data.length && this.empty !== a && changeIn(a, this.empty, at.box) < SAME) return true;
      const before = food.trail.find((p) => p.t < at.t && (dist(p.box, at.box) > size * 1.2 || overlap(p.box, at.box) < 0.05));
      if (!before) return false;
      const b = this.history.frames[this.history.near(before.t)];
      return a !== b && changeIn(a, b, at.box) < SAME;
    };
    if (!bare(food.trail.at(-1)!)) return;
    while (food.trail.length > 1 && bare(food.trail.at(-1)!)) food.trail.pop();
    const real = food.trail.at(-1)!;
    const f = food.follower;
    f.box = { ...real.box };
    f.seen = Math.min(f.seen, real.t);
    f.lost = true;
  }

  private add(i: number, box: Box, seen: SeenFood | null, shotAt = this.history.frames[i].t): Tracked | null {
    const start = this.history.frames[i];
    const b = { x: box.x, y: box.y, w: box.w, h: box.h };
    const food: Tracked = {
      id: this.nextId++, name: null, guessed: false, inCatalog: false, kg: null, confidence: 0, spoiled: false, shotAt, shotBox: b,
      follower: new Follower(start, b), votes: new Map(), trail: [{ t: start.t, box: b }], from: b, born: start.t, checked: 0, misses: 0,
    };
    if (seen) this.vote(food, seen, shotAt);
    if (!this.replay(food, i)) return null;
    this.foods.push(food);
    return food;
  }

  /** Runs a food forward from the photo it was seen in to the present. */
  private replay(food: Tracked, i: number): boolean {
    for (const f of this.history.frames.slice(i + 1)) {
      food.follower.update(f);
      if (!this.record(food, f.t)) return false;
    }
    return true;
  }

  private restart(food: Tracked, i: number, box: Box) {
    const b = { x: box.x, y: box.y, w: box.w, h: box.h };
    const start = this.history.frames[i];
    food.trail = food.trail.filter((p) => p.t < start.t);
    food.trail.push({ t: start.t, box: b });
    food.follower = new Follower(start, b);
    food.checked = 0;
    if (!this.replay(food, i)) this.foods = this.foods.filter((f) => f !== food);
  }

  private whereAt(food: Tracked, t: number): Box {
    let best = food.trail[0];
    for (const p of food.trail) if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
    return best?.box ?? food.follower.box;
  }

  /** YOLO's own word for a food it knows, shown until the AI names it. Never over the AI's name. */
  private guess(food: Tracked, b: SpotBox, t: number) {
    if (!b.label || (b.score ?? 0) < YOLO_NAME_SCORE || (food.name && !food.guessed)) return;
    const name = b.label.charAt(0).toUpperCase() + b.label.slice(1);
    Object.assign(food, { name, guessed: true, inCatalog: false, kg: YOLO_KG[b.label] ?? null, confidence: b.score, spoiled: false, shotAt: t, shotBox: { x: b.x, y: b.y, w: b.w, h: b.h } });
  }

  /** The name most looks agree on wins, so one odd answer doesn't rename the food. */
  private vote(food: Tracked, s: SeenFood, shotAt: number) {
    food.guessed = false;
    const v = food.votes.get(s.name);
    food.votes.set(s.name, { score: (v?.score ?? 0) + s.confidence, seen: s });
    const top = [...food.votes.values()].reduce((a, b) => (b.score > a.score ? b : a)).seen;
    Object.assign(food, { name: top.name, inCatalog: top.inCatalog, kg: top.kg, confidence: top.confidence, spoiled: top.spoiled });
    if (top === s) Object.assign(food, { shotAt, shotBox: { x: s.x, y: s.y, w: s.w, h: s.h } });
  }
}

/** Free AI keys allow 15 looks a minute per model: spend them when something happens, and keep a few for throws. */
export class LookBudget {
  private used: number[] = [];
  private blockedUntil = 0;
  /** Sized for a paid Gemini key (thousands of requests a minute); a free key allowed 15. */
  constructor(private perMinute = 40, private reserve = 6) {}

  /**
   * overLimit: the AI service said "too many this minute". Its limit is lower than ours, so from now on
   * keep under what fitted in the minute before it said so, or the next burst of throws hits the wall too.
   */
  block(until: number, overLimit = false) {
    this.blockedUntil = until;
    if (!overLimit) return;
    const last = this.used.at(-1) ?? 0;
    const fitted = this.used.filter((t) => last - t < 60_000).length;
    this.perMinute = Math.max(4, Math.min(this.perMinute, fitted - 1));
    this.reserve = Math.min(this.reserve, Math.floor(this.perMinute / 4));
  }
  waitMs(now: number) {
    return Math.max(0, this.blockedUntil - now);
  }
  /**
   * gap: how long since the last look this reason wants. Looks spread out as the minute fills up,
   * except for fresh ones: a new food nobody has named yet is what the person is waiting to see.
   */
  allow(now: number, gap: number, urgent = false, fresh = false): boolean {
    this.used = this.used.filter((t) => now - t < 60_000);
    if (now < this.blockedUntil) return false;
    const n = this.used.length;
    if (n >= this.perMinute - (urgent ? 0 : this.reserve)) return false;
    const slow = urgent || fresh ? 1 : n > this.perMinute * 0.4 ? 2.5 : 1;
    return now - (this.used.at(-1) ?? -Infinity) >= gap * slow;
  }
  spend(now: number) {
    this.used.push(now);
  }
}
