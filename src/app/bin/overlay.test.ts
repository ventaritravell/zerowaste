import { describe, expect, it } from "vitest";
import { boxColor, closeUpRect, coverTransform, fmtClock, foodLabel, toScreenBox } from "./overlay";

describe("closeUpRect", () => {
  it("is a square around the food with room to spare, in the camera's own pixels", () => {
    // a kiwi 5% of a 1280×720 frame wide, in the middle
    const r = closeUpRect({ x: 0.475, y: 0.45, w: 0.05, h: 0.1 }, 1280, 720);
    expect(r.w).toBe(r.h);
    expect(r.w).toBeGreaterThanOrEqual(144); // never smaller than a fifth of the frame's height
    expect(r.x + r.w / 2).toBeCloseTo(640, 0);
    expect(r.y + r.h / 2).toBeCloseTo(360, 0);
  });
  it("leads a moving food and widens, so a throw doesn't slip out of the close-up", () => {
    const box = { x: 0.1, y: 0.6, w: 0.1, h: 0.2 };
    const still = closeUpRect(box, 1440, 810);
    // moving up and right at a fifth of the frame in 100 ms
    const moving = closeUpRect(box, 1440, 810, { vx: 0.002, vy: -0.002 });
    expect(moving.w).toBeGreaterThan(still.w);
    expect(moving.x + moving.w / 2).toBeGreaterThan(still.x + still.w / 2);
    expect(moving.y + moving.h / 2).toBeLessThan(still.y + still.h / 2);
    // where the food is now stays in the shot
    expect(moving.x).toBeLessThan(0.1 * 1440);
  });
  it("stays inside the frame at the edges", () => {
    const r = closeUpRect({ x: 0.9, y: 0.85, w: 0.2, h: 0.3 }, 1280, 720);
    expect(r.x + r.w).toBeLessThan(1281);
    expect(r.y + r.h).toBeLessThan(721);
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeGreaterThanOrEqual(0);
  });
});

describe("coverTransform", () => {
  it("fits a phone's upright video whole, with bars at the sides, when asked to contain", () => {
    const t = coverTransform(720, 1280, 1280, 720, "contain");
    expect(t.scale).toBeCloseTo(0.5625);
    expect(t.dx).toBeCloseTo((1280 - 720 * 0.5625) / 2);
    expect(t.dy).toBeCloseTo(0);
  });
  it("fills a 16:9 frame from a 4:3 camera by cropping top and bottom", () => {
    const t = coverTransform(640, 480, 1280, 720);
    expect(t.scale).toBe(2);
    expect(t.dx).toBe(0);
    expect(t.dy).toBe(-120);
  });
  it("crops the sides when the camera is wider than the frame", () => {
    const t = coverTransform(1280, 720, 400, 400);
    expect(t.scale).toBeCloseTo(400 / 720);
    expect(t.dx).toBeCloseTo((400 - 1280 * (400 / 720)) / 2);
    expect(t.dy).toBe(0);
  });
});

describe("toScreenBox", () => {
  it("maps a camera-pixel box onto the displayed video", () => {
    const t = coverTransform(640, 480, 1280, 720);
    expect(toScreenBox({ originX: 100, originY: 100, width: 50, height: 40 }, t)).toEqual({ x: 200, y: 80, w: 100, h: 80 });
  });
});

describe("foodLabel", () => {
  it("names the foods the in-browser model knows and ignores everything else", () => {
    expect(foodLabel("banana")).toBe("Banana");
    expect(foodLabel("hot dog")).toBe("Hot dog");
    expect(foodLabel("person")).toBeNull();
    expect(foodLabel("cell phone")).toBeNull();
  });
});

describe("boxColor", () => {
  it("is lime when sure and tomato red when unsure", () => {
    expect(boxColor(0.8)).toBe("#8f97ff");
    expect(boxColor(0.4)).toBe("#ff5a3c");
  });
});

describe("fmtClock", () => {
  it("formats elapsed time as HH:MM:SS", () => {
    expect(fmtClock(0)).toBe("00:00:00");
    expect(fmtClock((42 * 60 + 16) * 1000 + 999)).toBe("00:42:16");
    expect(fmtClock(3 * 3600 * 1000)).toBe("03:00:00");
  });
});
