import { describe, expect, it } from "vitest";
import { calibrateUnitKg, pieceKg } from "./unitWeights";
import { parseDetections, parseLocated } from "./gemini";

describe("per-item piece weights", () => {
  it("knows one banana from one handful of spinach", () => {
    expect(pieceKg("Bananas")).toBeCloseTo(0.12);
    expect(pieceKg("baby spinach")).toBeCloseTo(0.03);
    expect(pieceKg("avocado pit")).toBeCloseTo(0.05);
    expect(pieceKg("grapefruit")).toBeCloseTo(0.35); // not a grape
    expect(pieceKg("grapefruit peel")).toBeCloseTo(0.1);
    expect(pieceKg("pineapple")).toBeCloseTo(1.2); // not an apple
    expect(pieceKg("watermelon")).toBeCloseTo(3);
    expect(pieceKg("papaya")).toBeCloseTo(0.5);
    expect(pieceKg("dragon fruit")).toBeCloseTo(0.35);
    expect(pieceKg("mystery stew")).toBeNull();
  });

  it("keeps the model's piece weight inside a sane range for known items", () => {
    expect(calibrateUnitKg("avocado", 0.9)).toBeCloseTo(0.3); // dense items get over-guessed
    expect(calibrateUnitKg("spinach", 0.3)).toBeCloseTo(0.045);
    expect(calibrateUnitKg("banana", 0.13)).toBeCloseTo(0.13); // a fair guess stays
    expect(calibrateUnitKg("dragon fruit", 0.4)).toBeCloseTo(0.4); // unknown: trust the model
  });

  it("detections and live boxes use the calibrated weight", () => {
    const reply = JSON.stringify({ items: [{ item: "avocado", category: "fruit", count: 2, unit_weight_kg: 1, estimated_weight_kg: 2, hand_visible: true, spoiled: false, confidence: 0.9 }] });
    expect(parseDetections(reply)[0].estimated_weight_kg).toBeCloseTo(0.6);
    const boxes = JSON.stringify({ items: [{ item: "avocado", box_2d: [0, 0, 500, 500], confidence: 0.9, count: 2, unit_weight_kg: 1 }] });
    expect(parseLocated(boxes)[0].kg).toBeCloseTo(0.6);
  });
});
