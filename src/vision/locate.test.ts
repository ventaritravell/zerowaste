import { beforeEach, describe, expect, it } from "vitest";
import { createMemoryDb, type Db } from "@/db/client";
import { seed } from "@/db/seed";
import { wasteLogs } from "@/db/schema";
import { GeminiVision, parseLocated } from "./gemini";
import { VisionUnavailableError, type Located, type VisionProvider } from "./types";
import { identifyHandler } from "@/server/identify";

describe("parseLocated", () => {
  it("keeps food with a sane box (0–1000, ymin,xmin,ymax,xmax) and drops the rest", () => {
    const text = JSON.stringify({
      items: [
        { item: "tomato", box_2d: [100, 200, 300, 400], confidence: 0.9 },
        { item: "bad box", box_2d: [300, 200, 100, 400], confidence: 0.9 },
        { item: "too few", box_2d: [1, 2, 3], confidence: 0.9 },
        { item: "", box_2d: [1, 2, 3, 4], confidence: 0.9 },
      ],
    });
    expect(parseLocated(text)).toEqual([{ item: "tomato", box: [100, 200, 300, 400], confidence: 0.9, kg: null }]);
    expect(parseLocated("nope")).toEqual([]);
  });

  it("weighs each food as pieces × one piece, for the live side readout", () => {
    const text = JSON.stringify({
      items: [
        { item: "banana", box_2d: [0, 0, 500, 500], confidence: 0.9, count: 3, unit_weight_kg: 0.12 },
        { item: "kiwi", box_2d: [0, 0, 500, 500], confidence: 0.9, count: 0, unit_weight_kg: 0.08 },
      ],
    });
    const [banana, kiwi] = parseLocated(text);
    expect(banana.kg).toBeCloseTo(0.36);
    expect(kiwi.kg).toBeNull();
  });

  it("clamps boxes that spill past the frame edge", () => {
    expect(parseLocated('{"items":[{"item":"x","box_2d":[-5,0,1010,500],"confidence":0.5}]}')[0].box).toEqual([0, 0, 1000, 500]);
  });
});

describe("GeminiVision.locate", () => {
  it("uses the same model fallback as detect", async () => {
    const tried: string[] = [];
    const v = new GeminiVision("k", ["gone", "good"], async () => ({
      models: {
        generateContent: async ({ model }: { model: string }) => {
          tried.push(model);
          if (model === "gone") throw new Error("404");
          return { text: '{"items":[{"item":"lemon","box_2d":[0,0,500,500],"confidence":0.8}]}' };
        },
      },
    }));
    expect(await v.locate("img", ["Lemons"])).toHaveLength(1);
    expect(tried).toEqual(["gone", "good"]);
  });
});

const req = (body: unknown) =>
  new Request("http://x/api/identify", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const IMG = "a".repeat(200);
const provider = (fn: () => Promise<Located[]>): VisionProvider => ({ detect: async () => [], locate: fn });

describe("identifyHandler", () => {
  let db: Db;
  beforeEach(async () => {
    db = await createMemoryDb();
    await seed(db, new Date("2026-12-16T12:00:00Z"));
  });

  it("returns catalog names and 0–1 boxes, and never writes to the bin log", async () => {
    const before = (await db.select().from(wasteLogs)).length;
    const res = await identifyHandler(req({ image: IMG }), {
      db,
      provider: provider(async () => [
        { item: "strawberry", box: [100, 200, 300, 600], confidence: 0.9 },
        { item: "pomegranate", box: [0, 0, 1000, 1000], confidence: 0.7, kg: 0.3 },
        { item: "coconut milk", box: [0, 0, 500, 500], confidence: 0.8 },
      ]),
    });
    expect(res.status).toBe(200);
    const { items } = await res.json();
    expect(items).toEqual([
      { name: "Strawberries", inCatalog: true, x: 0.2, y: 0.1, w: 0.4, h: 0.2, confidence: 0.9, kg: null },
      { name: "Pomegranate", inCatalog: false, x: 0, y: 0, w: 1, h: 1, confidence: 0.7, kg: 0.3 },
      // a different food that only shares a word with a catalog item keeps its own name
      { name: "Coconut milk", inCatalog: false, x: 0, y: 0, w: 0.5, h: 0.5, confidence: 0.8, kg: null },
    ]);
    expect((await db.select().from(wasteLogs)).length).toBe(before);
  });

  it("returns 503 when the AI is unavailable and 400 without an image", async () => {
    const down = provider(async () => {
      throw new VisionUnavailableError("down");
    });
    expect((await identifyHandler(req({ image: IMG }), { db, provider: down })).status).toBe(503);
    expect((await identifyHandler(req({}), { db, provider: down })).status).toBe(400);
  });
});
