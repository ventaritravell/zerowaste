import { describe, expect, it } from "vitest";
import { COCO, decodeYolo, letterbox, nms, toChw } from "./yolo";

const N = 8400;
const C = 80;

/** Fake YOLO output [84, N]: one row per value, one column per candidate. */
function output(cands: Array<{ i: number; cx: number; cy: number; w: number; h: number; cls: number; score: number }>) {
  const data = new Float32Array((4 + C) * N);
  for (const c of cands) {
    data[0 * N + c.i] = c.cx;
    data[1 * N + c.i] = c.cy;
    data[2 * N + c.i] = c.w;
    data[3 * N + c.i] = c.h;
    data[(4 + c.cls) * N + c.i] = c.score;
  }
  return data;
}

describe("letterbox", () => {
  it("fits a 1280×720 frame into 640 with bars top and bottom", () => {
    expect(letterbox(1280, 720)).toEqual({ scale: 0.5, padX: 0, padY: 140, w: 640, h: 360 });
  });
});

describe("decodeYolo", () => {
  it("returns boxes in the original frame's pixels with the class name", () => {
    const banana = COCO.indexOf("banana");
    // in the 640 square: centre (320, 320), 100×60 → in 1280×720: centre (640, 360), 200×120
    const data = output([{ i: 7, cx: 320, cy: 320, w: 100, h: 60, cls: banana, score: 0.9 }]);
    const [d] = decodeYolo(data, letterbox(1280, 720));
    expect(d).toMatchObject({ x: 540, y: 300, w: 200, h: 120, label: "banana" });
    expect(d.score).toBeCloseTo(0.9);
  });

  it("drops weak candidates and things that are never thrown-away food", () => {
    const data = output([
      { i: 1, cx: 100, cy: 300, w: 50, h: 50, cls: COCO.indexOf("apple"), score: 0.1 },
      { i: 2, cx: 300, cy: 300, w: 50, h: 50, cls: COCO.indexOf("person"), score: 0.95 },
      { i: 3, cx: 500, cy: 300, w: 50, h: 50, cls: COCO.indexOf("orange"), score: 0.6 },
    ]);
    expect(decodeYolo(data, letterbox(640, 640)).map((d) => d.label)).toEqual(["orange"]);
  });
});

describe("nms", () => {
  it("keeps the strongest of overlapping boxes, whatever class each guessed", () => {
    const a = { x: 0, y: 0, w: 100, h: 100, score: 0.9, label: "apple" };
    const b = { x: 5, y: 5, w: 100, h: 100, score: 0.7, label: "orange" };
    const c = { x: 300, y: 300, w: 50, h: 50, score: 0.5, label: "banana" };
    expect(nms([b, c, a])).toEqual([a, c]);
  });

  it("caps how many boxes it returns", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ x: i * 100, y: 0, w: 50, h: 50, score: 1 - i / 100, label: "apple" }));
    expect(nms(many, 0.45, 8)).toHaveLength(8);
  });
});

describe("toChw", () => {
  it("turns RGBA pixels into the model's planar 0–1 RGB", () => {
    const rgba = new Uint8ClampedArray([255, 0, 51, 255, 0, 102, 0, 255]); // 2 pixels
    expect(Array.from(toChw(rgba, 2), (v) => Math.round(v * 100) / 100)).toEqual([1, 0, 0, 0.4, 0.2, 0]);
  });
});
