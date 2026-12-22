import { describe, expect, it } from "vitest";
import { Follower, FOLLOW_W, type Frame } from "./follow";
import { BinWatch, LookBudget, atBin, binZone, family, motionIn, type SeenFood } from "./watch";

const W = FOLLOW_W;
const H = 108;
const BIN = { x: 0.45, y: 0.55, w: 0.3, h: 0.45 };

/** A tiled floor with a skin-coloured arm and a yellow banana at (cx, cy); null = nothing held. */
function scene(t: number, food: { cx: number; cy: number } | null): Frame {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const tile = x % 24 < 2 || y % 24 < 2 ? 70 : 120 + ((x * 7 + y * 13) % 11);
      let c = [tile, tile * 0.7, tile * 0.5];
      if (food) {
        const dx = x - food.cx * W;
        const dy = y - food.cy * H;
        if (Math.abs(dx) < 6 && dy < -8) c = [210, 170, 150];
        if ((dx * dx) / 144 + (dy * dy) / 81 < 1) c = dx > 4 ? [190, 160, 40] : [235, 205, 60];
      }
      data.set([c[0], c[1], c[2], 255], i);
    }
  }
  return { w: W, h: H, data, t };
}
const boxAt = (cx: number, cy: number) => ({ x: cx - 12 / W, y: cy - 9 / H, w: 24 / W, h: 18 / H });
const seen = (cx: number, cy: number, more: Partial<SeenFood> = {}): SeenFood => ({
  ...boxAt(cx, cy), name: "Bananas", inCatalog: true, kg: 0.12, confidence: 0.9, inBin: false, spoiled: false, ...more,
});
/** Runs t0..t1 at 30 frames a second with the food where `at` says. */
function run(w: BinWatch, t0: number, t1: number, at: (t: number) => { cx: number; cy: number } | null) {
  for (let t = t0; t <= t1; t += 33) w.frame(scene(t, at(t)));
}
/** Held at the left, carried to the bin from 1 s to 2 s, let go at 2 s. */
const throwIt = (t: number) => (t < 1000 ? { cx: 0.2, cy: 0.3 } : t < 2000 ? { cx: 0.2 + 0.4 * ((t - 1000) / 1000), cy: 0.3 + 0.2 * ((t - 1000) / 1000) } : null);

describe("Follower", () => {
  it("stays on food that a hand moves, and knows when it is gone", () => {
    const f = new Follower(scene(0, { cx: 0.2, cy: 0.3 }), boxAt(0.2, 0.3));
    for (let t = 33; t < 2000; t += 33) f.update(scene(t, throwIt(t)));
    expect(f.box.x + f.box.w / 2).toBeCloseTo(0.6, 1);
    expect(f.box.y + f.box.h / 2).toBeCloseTo(0.5, 1);
    for (let t = 2000; t < 2500; t += 33) f.update(scene(t, null));
    expect(f.lost).toBe(true);
    expect(f.box.x + f.box.w / 2).toBeCloseTo(0.6, 1); // stays put, doesn't wander over the floor
  });
});

describe("BinWatch", () => {
  it("catches a slow answer up: the box lands where the food is now, not where it was", () => {
    const w = new BinWatch();
    run(w, 0, 1800, throwIt);
    w.answer([seen(0.2, 0.3)], BIN, 500, true); // photo from 0.5 s, answered at 1.8 s
    const b = w.foods[0].follower.box;
    expect(b.x + b.w / 2).toBeCloseTo(throwIt(1800)!.cx, 1);
  });

  it("logs a throw once when the food vanishes at the bin, even if the AI never answers again", () => {
    const w = new BinWatch();
    run(w, 0, 500, throwIt);
    w.answer([seen(0.2, 0.3)], BIN, 400, true);
    run(w, 533, 3000, throwIt);
    expect(w.unsure).toBe(true);
    expect(w.thrown(3000)).toEqual([]);
    expect(w.thrown(5000)).toMatchObject([{ name: "Bananas", kg: 0.12 }]);
    expect(w.thrown(9000)).toEqual([]);
  });

  it("logs it even when it was already in the bin before the name came back", () => {
    const w = new BinWatch();
    run(w, 0, 3000, throwIt);
    w.answer([seen(0.2, 0.3)], BIN, 500, true);
    expect(w.foods).toHaveLength(0);
    expect(w.thrown(5000)).toHaveLength(1);
  });

  it("a second look settles it: gone → logged now, still in the hand → not logged", () => {
    // hidden for a moment behind the arm, then back in sight
    const hidden = (t: number) => (t > 2700 ? { cx: 0.62, cy: 0.45 } : throwIt(t));
    const start = (at = throwIt) => {
      const w = new BinWatch();
      run(w, 0, 500, at);
      w.answer([seen(0.2, 0.3)], BIN, 400, true);
      run(w, 533, 3000, at);
      return w;
    };
    const gone = start();
    gone.answer([seen(0.6, 0.8, { inBin: true })], BIN, 2900, true);
    expect(gone.thrown(3000)).toHaveLength(1);
    const lying = start();
    lying.answer([seen(0.6, 0.85)], BIN, 2900, true); // the AI forgot to tick "in the bin"
    expect(lying.thrown(3000)).toHaveLength(1);
    const kept = start(hidden);
    kept.answer([seen(0.62, 0.45)], BIN, 2900, true);
    run(kept, 3033, 5900, hidden);
    expect(kept.thrown(6000)).toEqual([]);
  });

  it("doesn't log food that leaves the picture away from the bin, or when no bin is in view", () => {
    const away = new BinWatch();
    const leave = (t: number) => (t < 1500 ? { cx: 0.2 - 0.05 * (t / 1500), cy: 0.3 } : null);
    run(away, 0, 500, leave);
    away.answer([seen(0.19, 0.3)], BIN, 400, true);
    run(away, 533, 3000, leave);
    expect(away.thrown(9000)).toEqual([]);
    const noBin = new BinWatch();
    run(noBin, 0, 500, throwIt);
    noBin.answer([seen(0.2, 0.3)], null, 400, true);
    run(noBin, 533, 3000, throwIt);
    expect(noBin.thrown(9000)).toEqual([]);
  });

  it("ignores what already lies in the bin, but logs a new food that got there too fast to be named", () => {
    const w = new BinWatch();
    run(w, 0, 100, () => null);
    w.answer([seen(0.6, 0.8, { name: "Bread", inBin: true })], BIN, 60, false);
    expect(w.thrown(100)).toEqual([]);
    run(w, 133, 900, () => null);
    w.answer([seen(0.6, 0.8, { name: "Bread", inBin: true }), seen(0.5, 0.8, { name: "Potato", inBin: true })], BIN, 800, true);
    expect(w.thrown(900).map((t) => t.name)).toEqual(["Potato"]);
    run(w, 933, 1500, () => null);
    w.answer([seen(0.5, 0.8, { name: "Potatoes", inBin: true })], BIN, 1400, true);
    expect(w.thrown(1500)).toEqual([]);
  });

  it("catches throws one right after another, without anyone showing the food", () => {
    const w = new BinWatch();
    run(w, 0, 100, () => null);
    w.answer([seen(0.6, 0.8, { name: "Bread", inBin: true })], BIN, 60, false);
    run(w, 133, 900, () => null);
    w.answer([seen(0.6, 0.8, { name: "Bread", inBin: true }), seen(0.5, 0.8, { name: "Potato", inBin: true })], BIN, 800, true);
    expect(w.thrown(900).map((t) => t.name)).toEqual(["Potato"]);
    // under a second later, an apple lands too
    run(w, 933, 1600, () => null);
    w.answer([seen(0.6, 0.8, { name: "Bread", inBin: true }), seen(0.5, 0.8, { name: "Potato", inBin: true }), seen(0.4, 0.8, { name: "Apple", inBin: true })], BIN, 1500, true);
    expect(w.thrown(1600).map((t) => t.name)).toEqual(["Apple"]);
  });

  it("logs a second banana that lands in the bin, but not one that just lies there", () => {
    const w = new BinWatch();
    const first = () => ({ cx: 0.7, cy: 0.8 });
    run(w, 0, 100, first);
    w.answer([seen(0.7, 0.8, { inBin: true })], BIN, 60, false); // a banana already lies in the bin
    run(w, 133, 900, first);
    w.answer([seen(0.7, 0.8, { inBin: true })], BIN, 800, true); // someone walked past: nothing new
    expect(w.thrown(900)).toEqual([]);
    const second = () => ({ cx: 0.45, cy: 0.8 }); // another banana lands on a new spot
    run(w, 933, 1600, second);
    w.answer([seen(0.45, 0.8, { inBin: true })], BIN, 1500, true);
    expect(w.thrown(1600).map((t) => t.name)).toEqual(["Bananas"]);
    run(w, 1633, 2300, second);
    w.answer([seen(0.45, 0.8, { inBin: true })], BIN, 2200, true); // the same banana, still lying there
    expect(w.thrown(2300)).toEqual([]);
  });

  it("logs one throw when the same food ended up followed twice", () => {
    const w = new BinWatch();
    run(w, 0, 500, throwIt);
    // the AI boxes the one banana twice, half a box apart, under two names
    w.answer([seen(0.2, 0.3), seen(0.2 + 12 / W, 0.3, { name: "Banana peel" })], BIN, 400, true);
    expect(w.foods).toHaveLength(2);
    run(w, 533, 3000, throwIt);
    expect(w.thrown(6000)).toHaveLength(1);
  });

  it("logs a food once when it is thrown, seen again on its way down, and gone again", () => {
    const w = new BinWatch();
    run(w, 0, 500, throwIt);
    w.answer([seen(0.2, 0.3)], BIN, 400, true);
    run(w, 533, 3000, throwIt);
    expect(w.thrown(5000)).toHaveLength(1);
    // a later look still finds a banana by the bin's mouth, then it is gone for good
    const bounce = (t: number) => (t < 6500 ? { cx: 0.62, cy: 0.42 } : null);
    run(w, 5033, 5400, bounce);
    w.answer([seen(0.62, 0.42, { name: "Bananas" })], BIN, 5300, true);
    run(w, 5433, 7000, (t) => (t < 5800 ? { cx: 0.62, cy: 0.42 + (t - 5400) / 4000 } : null));
    w.answer([], BIN, 6900, true);
    expect(w.thrown(9000)).toEqual([]);
  });

  it("logs one throw when a later look renames the food (avocado, then cucumber)", () => {
    const w = new BinWatch();
    run(w, 0, 500, throwIt);
    w.answer([seen(0.2, 0.3, { name: "Avocado", confidence: 0.95 })], BIN, 400, true);
    run(w, 533, 1300, throwIt);
    // mid-throw the next look calls it a cucumber, its box a bit ahead of where the follower is
    w.answer([seen(0.52, 0.36, { name: "Cucumber", inCatalog: false })], BIN, 1300, true);
    run(w, 1333, 1700, throwIt);
    w.answer([seen(0.48, 0.44, { name: "Cucumber", inCatalog: false })], BIN, 1700, true);
    run(w, 1733, 3000, throwIt);
    const out = w.thrown(6000);
    expect(out).toHaveLength(1);
    expect(out[0].name).toBe("Cucumber");
  });

  it("logs a thrown orange once when the look into the bin calls it a mandarin", () => {
    const w = new BinWatch();
    run(w, 0, 500, throwIt);
    w.answer([seen(0.2, 0.3, { name: "Oranges" })], BIN, 400, true);
    run(w, 533, 3000, throwIt);
    expect(w.thrown(6000).map((t) => t.name)).toEqual(["Oranges"]);
    run(w, 6033, 6500, () => ({ cx: 0.6, cy: 0.8 }));
    w.answer([seen(0.6, 0.8, { name: "Mandarin", inBin: true })], BIN, 6400, true);
    expect(w.thrown(6500)).toEqual([]);
  });

  it("logs it once when the bin look names it before the follower sees it gone (cherimoya, then avocado)", () => {
    const w = new BinWatch();
    run(w, 0, 500, throwIt);
    w.answer([seen(0.2, 0.3, { name: "Avocado" })], BIN, 400, true);
    run(w, 533, 2033, throwIt);
    w.answer([seen(0.6, 0.8, { name: "Cherimoya", inBin: true })], BIN, 2033, true);
    run(w, 2066, 3000, throwIt);
    expect(w.thrown(6000).map((t) => t.name)).toEqual(["Cherimoya"]);
  });

  it("still logs two of the same food thrown a while apart", () => {
    const w = new BinWatch();
    run(w, 0, 500, throwIt);
    w.answer([seen(0.2, 0.3)], BIN, 400, true);
    run(w, 533, 3000, throwIt);
    expect(w.thrown(5000)).toHaveLength(1);
    const again = (t: number) => throwIt(t - 9000);
    run(w, 9000, 9500, again);
    w.answer([seen(0.2, 0.3)], BIN, 9400, true);
    run(w, 9533, 12000, again);
    expect(w.thrown(15000)).toHaveLength(1);
  });

  it("lets go of a box that slid onto the floor, and still counts the throw", () => {
    const w = new BinWatch();
    run(w, 0, 500, throwIt);
    w.answer([seen(0.2, 0.3)], BIN, 400, true);
    run(w, 533, 1950, throwIt);
    // force the slip: the box ends up on bare floor, away from the bin
    const f = w.foods[0];
    Object.assign(f.follower, new Follower(scene(1980, null), boxAt(0.35, 0.8)));
    run(w, 1990, 2600, () => null);
    expect(w.foods).toHaveLength(0);
    expect(w.thrown(6000)).toHaveLength(1);
  });

  it("drops a named box the AI no longer sees twice in a row", () => {
    const w = new BinWatch();
    const still = () => ({ cx: 0.2, cy: 0.3 });
    run(w, 0, 900, still);
    w.answer([seen(0.2, 0.3)], BIN, 300, true);
    w.answer([], BIN, 600, true);
    expect(w.foods).toHaveLength(1);
    w.answer([], BIN, 800, true);
    expect(w.foods).toHaveLength(0);
    expect(w.thrown(9000)).toEqual([]);
  });

  it("keeps the name most looks agree on", () => {
    const w = new BinWatch();
    run(w, 0, 900, () => ({ cx: 0.2, cy: 0.3 }));
    w.answer([seen(0.2, 0.3, { name: "Banana peel" })], BIN, 300, true);
    w.answer([seen(0.2, 0.3, { name: "Banana peel" })], BIN, 600, true);
    w.answer([seen(0.2, 0.3, { name: "Bananas" })], BIN, 800, true);
    expect(w.foods.map((f) => f.name)).toEqual(["Banana peel"]);
  });

  it("follows what YOLO spots until the AI names it, and drops it when the AI says it isn't food", () => {
    const w = new BinWatch();
    run(w, 0, 300, () => ({ cx: 0.2, cy: 0.3 }));
    w.spot([boxAt(0.2, 0.3)], 200);
    expect(w.foods.map((f) => f.name)).toEqual([null]);
    w.answer([], BIN, 280, true);
    expect(w.foods).toEqual([]);
    w.spot([boxAt(0.2, 0.3)], 300);
    expect(w.foods).toEqual([]);
  });
});

describe("YOLO's own name", () => {
  it("names a food YOLO knows at once, and the AI's name replaces it", () => {
    const w = new BinWatch();
    run(w, 0, 300, () => ({ cx: 0.2, cy: 0.3 }));
    w.spot([{ ...boxAt(0.2, 0.3), label: "orange", score: 0.6 }], 200);
    expect(w.foods.map((f) => f.name)).toEqual(["Orange"]);
    expect(w.foods[0].kg).toBeCloseTo(0.2);
    w.answer([seen(0.2, 0.3, { name: "Mandarin", kg: 0.08 })], BIN, 280, true);
    expect(w.foods.map((f) => f.name)).toEqual(["Mandarin"]);
    // YOLO keeps seeing an "orange" there: the AI's word stands
    for (const t of [290, 300]) w.spot([{ ...boxAt(0.2, 0.3), label: "orange", score: 0.7 }], t);
    expect(w.foods.map((f) => f.name)).toEqual(["Mandarin"]);
  });

  it("names an unnamed food YOLO boxes later", () => {
    const w = new BinWatch();
    run(w, 0, 300, () => ({ cx: 0.2, cy: 0.3 }));
    w.spot([boxAt(0.2, 0.3)], 200);
    w.spot([{ ...boxAt(0.2, 0.3), label: "banana", score: 0.5 }], 266);
    expect(w.foods.map((f) => f.name)).toEqual(["Banana"]);
  });

  it("doesn't name it from a weak guess", () => {
    const w = new BinWatch();
    run(w, 0, 300, () => ({ cx: 0.2, cy: 0.3 }));
    w.spot([{ ...boxAt(0.2, 0.3), label: "orange", score: 0.2 }], 200);
    expect(w.foods.map((f) => f.name)).toEqual([null]);
  });
});

describe("movement that wakes the AI", () => {
  it("counts a hand at the bin, and not someone walking past at the side", () => {
    const zone = binZone(BIN);
    const still = scene(0, null);
    const atTheBin = scene(200, { cx: 0.6, cy: 0.45 }); // over the bin's mouth
    const pastTheSide = scene(200, { cx: 0.08, cy: 0.4 }); // far left, nowhere near the bin
    expect(motionIn(atTheBin, still, zone)).toBeGreaterThan(0.012);
    expect(motionIn(pastTheSide, still, zone)).toBe(0);
  });

  it("watches the whole picture until it knows where the bin is", () => {
    expect(motionIn(scene(200, { cx: 0.08, cy: 0.4 }), scene(0, null), null)).toBeGreaterThan(0);
  });

  it("reaches above the bin, where food comes from, and stays inside the picture", () => {
    const z = binZone(BIN);
    expect(z.y).toBeLessThan(BIN.y - 0.2);
    expect(z.x).toBeGreaterThanOrEqual(0);
    expect(z.x + z.w).toBeCloseTo(Math.min(1, z.x + z.w), 9);
    expect(z.y + z.h).toBeCloseTo(1, 9); // down to the bin's base at the picture's edge
  });
});

it("knows the same fruit by its many names", () => {
  expect(["Bananas", "Banana peel", "banana"].map(family)).toEqual(["banana", "banana", "banana"]);
  expect(["Potatoes", "Strawberries", "Tomato"].map(family)).toEqual(["potato", "strawberry", "tomato"]);
});

it("counts food let go above the bin, not food held far to its side", () => {
  expect(atBin(boxAt(0.6, 0.45), BIN)).toBe(true);
  expect(atBin(boxAt(0.1, 0.4), BIN)).toBe(false);
  expect(atBin(boxAt(0.3, 0.4), BIN, 0.0004)).toBe(true); // on its way there
});

describe("LookBudget", () => {
  it("never passes the per-minute limit, and keeps looks back for throws", () => {
    const b = new LookBudget(12, 3);
    let n = 0;
    for (let t = 0; t < 60_000; t += 100) if (b.allow(t, 1500)) {
      b.spend(t);
      n++;
    }
    expect(n).toBe(9);
    expect(b.allow(59_990, 600, true)).toBe(true);
  });
  it("names a new food at once, even after a busy minute", () => {
    const b = new LookBudget(12, 3);
    for (const t of [0, 3000, 6000, 9000, 12_000, 15_000]) b.spend(t);
    expect(b.allow(15_600, 1200)).toBe(false); // a relook waits, spread out
    expect(b.allow(15_600, 500, false, true)).toBe(true); // something new and unnamed doesn't
    expect(b.allow(15_300, 500, false, true)).toBe(false); // but not twice at once
  });
  it("still keeps the per-minute limit for new food", () => {
    const b = new LookBudget(12, 3);
    let n = 0;
    for (let t = 0; t < 60_000; t += 100) if (b.allow(t, 500, false, true)) {
      b.spend(t);
      n++;
    }
    expect(n).toBe(9);
  });
  it("on a paid key, looks up to 40 times a minute and keeps 6 of them for throws", () => {
    const b = new LookBudget();
    let n = 0;
    for (let t = 0; t < 60_000; t += 100) if (b.allow(t, 500, false, true)) {
      b.spend(t);
      n++;
    }
    expect(n).toBe(34);
    expect(b.allow(59_990, 0, true)).toBe(true);
  });

  it("after the AI service says too many, keeps under what fitted in that minute", () => {
    const b = new LookBudget(40, 6);
    for (let t = 0; t < 30_000; t += 1500) b.spend(t); // 20 looks, then Google says no
    b.block(60_000, true);
    let n = 0;
    for (let t = 60_000; t < 120_000; t += 100) if (b.allow(t, 500, false, true)) {
      b.spend(t);
      n++;
    }
    expect(n).toBeLessThan(20);
    expect(n).toBeGreaterThan(10);
  });

  it("waits as long as the AI service asks", () => {
    const b = new LookBudget();
    b.block(20_000);
    expect(b.allow(10_000, 0, true)).toBe(false);
    expect(b.waitMs(10_000)).toBe(10_000);
    expect(b.allow(20_001, 0)).toBe(true);
  });
});
