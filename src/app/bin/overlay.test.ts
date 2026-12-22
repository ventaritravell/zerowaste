import { describe, expect, it } from "vitest";
import { boxColor, coverTransform, fmtClock, foodLabel, toScreenBox } from "./overlay";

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
