import { describe, expect, it } from "vitest";
import { Tracker, iou } from "./tracker";

const box = (x: number, y: number, w = 100, h = 100) => ({ x, y, w, h });

describe("iou", () => {
  it("is 1 for the same box and 0 for disjoint boxes", () => {
    expect(iou(box(0, 0), box(0, 0))).toBe(1);
    expect(iou(box(0, 0), box(500, 500))).toBe(0);
    expect(iou(box(0, 0), box(50, 0))).toBeCloseTo(1 / 3);
  });
});

describe("Tracker", () => {
  it("keeps the AI's weight with the box, and through a short disappearance", () => {
    const t = new Tracker();
    t.detect([{ ...box(100, 100), label: null, score: 0.8 }], 0);
    t.name([{ ...box(100, 100), name: "Bananas", inCatalog: true, kg: 0.36 }], 200);
    expect(t.tracks[0].kg).toBe(0.36);
    t.detect([], 1000); // out of sight
    expect(t.tracks).toHaveLength(0);
    t.detect([{ ...box(110, 100), label: null, score: 0.8 }], 1100); // back nearby
    expect(t.tracks[0]).toMatchObject({ name: "Bananas", kg: 0.36 });
  });

  it("keeps boxes alive longer when detections come less often (slow phones)", () => {
    const t = new Tracker();
    t.detect([{ ...box(100, 100), label: null, score: 0.8 }], 0);
    t.detect([], 600);
    expect(t.tracks).toHaveLength(0); // default: gone after ~450 ms
    const slow = new Tracker();
    slow.keepMs = 1000;
    slow.detect([{ ...box(100, 100), label: null, score: 0.8 }], 0);
    slow.detect([], 600);
    expect(slow.tracks).toHaveLength(1);
  });

  it("keeps the same id as an object moves, and the drawn box glides instead of jumping", () => {
    const t = new Tracker();
    t.detect([{ ...box(100, 100), label: "Banana", score: 0.8 }], 0);
    const id = t.tracks[0].id;
    t.detect([{ ...box(130, 100), label: "Banana", score: 0.8 }], 33);
    expect(t.tracks).toHaveLength(1);
    expect(t.tracks[0].id).toBe(id);
    t.step(8); // one 120 Hz frame
    const x = t.tracks[0].x;
    expect(x).toBeGreaterThan(100);
    expect(x).toBeLessThan(130);
    t.step(400); // catches up with where it should be (including a short prediction ahead)
    expect(t.tracks[0].x).toBeCloseTo(t.tracks[0].target.x, 0);
    expect(t.tracks[0].x).toBeGreaterThanOrEqual(130);
  });

  it("keeps the box and its name when the food moves fast (no overlap between frames)", () => {
    const t = new Tracker();
    t.detect([{ ...box(100, 100), label: "Banana", score: 0.8 }], 0);
    t.name([{ ...box(100, 100), name: "Banana", inCatalog: false }], 5);
    t.detect([{ ...box(220, 130), label: "Banana", score: 0.8 }], 40);
    expect(t.tracks).toHaveLength(1);
    expect(t.tracks[0].name).toBe("Banana");
  });

  it("gets its name back when the detector loses the food for a moment", () => {
    const t = new Tracker();
    t.detect([{ ...box(100, 100), label: null, score: 0.5 }], 0);
    t.name([{ ...box(100, 100), name: "Lemons", inCatalog: true }], 5);
    t.detect([], 600); // lost long enough for the box to go
    expect(t.tracks).toHaveLength(0);
    t.detect([{ ...box(180, 110), label: null, score: 0.5 }], 900); // back, a bit further on
    expect(t.tracks[0].name).toBe("Lemons");
  });

  it("matches Gemini's late answer to where each box was when the photo was taken", () => {
    const t = new Tracker();
    t.detect([{ ...box(100, 100), label: null, score: 0.5 }], 0);
    const shot = t.snapshot();
    t.detect([{ ...box(150, 100), label: null, score: 0.5 }], 30);
    t.detect([{ ...box(210, 100), label: null, score: 0.5 }], 60); // moved on while Gemini thought
    t.name([{ ...box(100, 100), name: "Peppers", inCatalog: true }], 900, shot);
    expect(t.tracks).toHaveLength(1);
    expect(t.tracks[0].name).toBe("Peppers");
  });

  it("keeps moving a box in the food's direction between detections, then stops guessing", () => {
    const t = new Tracker();
    t.detect([{ ...box(100, 100), label: null, score: 0.5 }], 0);
    t.detect([{ ...box(110, 100), label: null, score: 0.5 }], 20); // moving right at 0.5 px/ms
    t.step(40);
    expect(t.tracks[0].target.x).toBeGreaterThan(110);
    const x = t.tracks[0].target.x;
    t.step(1000); // no new detection for a long time: prediction must stop, not fly away
    expect(t.tracks[0].target.x).toBeLessThan(x + 120);
  });

  it("does not merge two different foods that sit side by side", () => {
    const t = new Tracker();
    t.detect([{ ...box(0, 0), label: "Banana", score: 0.8 }, { ...box(400, 0), label: "Apple", score: 0.8 }], 0);
    t.detect([{ ...box(10, 0), label: "Banana", score: 0.8 }, { ...box(390, 0), label: "Apple", score: 0.8 }], 40);
    expect(t.tracks).toHaveLength(2);
  });

  it("does not flicker: a box survives one or two missed frames, then goes", () => {
    const t = new Tracker();
    t.detect([{ ...box(0, 0), label: null, score: 0.5 }], 0);
    t.detect([], 100);
    expect(t.tracks).toHaveLength(1);
    t.detect([], 1000);
    expect(t.tracks).toHaveLength(0);
  });

  it("a Gemini name sticks to the box it overlaps and survives later frames", () => {
    const t = new Tracker();
    t.detect([{ ...box(100, 100), label: "Apple", score: 0.6 }], 0);
    t.name([{ ...box(105, 95), name: "Tomatoes", inCatalog: true }], 10);
    t.detect([{ ...box(140, 100), label: "Apple", score: 0.6 }], 40);
    expect(t.tracks[0].name).toBe("Tomatoes");
    expect(t.unnamed(40)).toHaveLength(0);
  });

  it("adds a box for food Gemini saw that the fast detector missed, and lets it fade", () => {
    const t = new Tracker();
    t.name([{ ...box(300, 300), name: "Lettuce", inCatalog: true }], 0);
    expect(t.tracks.map((x) => x.name)).toEqual(["Lettuce"]);
    t.detect([], 1000);
    expect(t.tracks).toHaveLength(1);
    t.detect([], 3000);
    expect(t.tracks).toHaveLength(0);
  });

  it("lists boxes still waiting for a name once they have been on screen briefly", () => {
    const t = new Tracker();
    t.detect([{ ...box(0, 0), label: null, score: 0.5 }], 0);
    expect(t.unnamed(50)).toHaveLength(0);
    expect(t.unnamed(300)).toHaveLength(1);
  });
});
