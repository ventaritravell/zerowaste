import { beforeEach, describe, expect, it } from "vitest";
import { createMemoryDb, type Db } from "@/db/client";
import { seed } from "@/db/seed";
import { wasteLogs } from "@/db/schema";
import { isScrap, matchIngredient } from "./match";
import { CONFIDENCE_THRESHOLD, VisionUnavailableError, type Detection, type VisionProvider } from "./types";
import { DEFAULT_GEMINI_MODELS, GeminiVision, detectPrompt, geminiModelsFrom, parseDetections } from "./gemini";
import { detectHandler } from "@/server/detect";

const catalog = [
  { id: 1, name: "Tomatoes", aliases: ["tomato", "tomate"] },
  { id: 2, name: "Peppers", aliases: ["pepper", "pimiento", "pimientos"] },
  { id: 3, name: "Lemons", aliases: ["lemon", "limón"] },
];

describe("matchIngredient", () => {
  it("matches names, aliases, plurals and accents", () => {
    expect(matchIngredient("Tomatoes", catalog)?.id).toBe(1);
    expect(matchIngredient("tomate", catalog)?.id).toBe(1);
    expect(matchIngredient("Pimientos", catalog)?.id).toBe(2);
    expect(matchIngredient("red pepper", catalog)?.id).toBe(2);
    expect(matchIngredient("limon", catalog)?.id).toBe(3);
    expect(matchIngredient("banana", catalog)).toBeNull();
  });
});

describe("isScrap", () => {
  it("knows peels, rinds, cores and pits from the food itself", () => {
    for (const s of ["banana peel", "Orange peels", "lemon rind", "apple core", "avocado pit", "mango skin", "pineapple top"]) expect(isScrap(s)).toBe(true);
    for (const s of ["banana", "peeled orange", "lemons", "top-shelf yogurt"]) expect(isScrap(s)).toBe(false);
  });
});

describe("parseDetections", () => {
  it("drops malformed entries and never throws on bad JSON", () => {
    expect(parseDetections("not json")).toEqual([]);
    expect(parseDetections('{"items":[{"item":"tomato","category":"produce","estimated_weight_kg":0.4,"confidence":0.9},{"item":5}]}')).toHaveLength(1);
    expect(parseDetections('{"items":[{"item":"x","category":"y","estimated_weight_kg":-1,"confidence":0.9}]}')).toEqual([]);
  });
});

describe("GeminiVision model fallback", () => {
  const ok = '{"items":[{"item":"Tomatoes","category":"produce","estimated_weight_kg":0.12,"confidence":0.95}]}';
  const clientThat = (fails: Record<string, string>, tried: string[]) => async () => ({
    models: {
      generateContent: async ({ model }: { model: string }) => {
        tried.push(model);
        if (fails[model]) throw new Error(fails[model]);
        return { text: ok };
      },
    },
  });

  it("gives up on a model that hangs and asks the next one", async () => {
    const v = new GeminiVision(
      "k",
      ["slow", "fast"],
      async () => ({
        models: {
          generateContent: ({ model, config }: { model: string; config?: { abortSignal?: AbortSignal } }) =>
            model === "slow"
              ? new Promise((_, reject) => config?.abortSignal?.addEventListener("abort", () => reject(new Error("aborted"))))
              : Promise.resolve({ text: ok }),
        },
      }),
      50,
    );
    expect(await v.detect("img", [])).toHaveLength(1);
  });

  it("defaults to the steadiest fast model, not the retired 'flash-latest' alias", () => {
    expect(DEFAULT_GEMINI_MODELS[0]).toBe("gemini-3.1-flash-lite");
    expect(DEFAULT_GEMINI_MODELS).not.toContain("gemini-flash-latest");
  });

  it("moves to the next model when one is gone or busy", async () => {
    const tried: string[] = [];
    const v = new GeminiVision("k", ["gone", "busy", "good"], clientThat({ gone: "404 NOT_FOUND", busy: "503 UNAVAILABLE" }, tried));
    expect(await v.detect("img", ["Tomatoes"])).toHaveLength(1);
    expect(tried).toEqual(["gone", "busy", "good"]);
  });

  it("reports unavailable with every model's error when all fail", async () => {
    const v = new GeminiVision("k", ["a", "b"], clientThat({ a: "404 A", b: "503 B" }, []));
    await expect(v.detect("img", [])).rejects.toThrow(/a: 404 A.*b: 503 B/);
  });

  it("reads a comma-separated GEMINI_MODEL list", () => {
    expect(geminiModelsFrom(" x , y ,")).toEqual(["x", "y"]);
    expect(geminiModelsFrom(undefined)).toEqual(DEFAULT_GEMINI_MODELS);
  });
});

const fake = (fn: () => Promise<Detection[]>): VisionProvider => ({ detect: fn });
const req = (body: unknown) =>
  new Request("http://x/api/detect", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const IMG = "a".repeat(200);

describe("detectHandler", () => {
  let db: Db;
  beforeEach(async () => {
    db = await createMemoryDb();
    await seed(db, new Date("2026-12-17T12:00:00+01:00"));
  });

  it("logs a confident strawberry with cost", async () => {
    const before = await db.$count(wasteLogs);
    const res = await detectHandler(req({ image: IMG, thumbnail: "t" }), {
      db,
      provider: fake(async () => [{ item: "strawberry", category: "produce", estimated_weight_kg: 0.5, confidence: 0.92 }]),
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.items).toHaveLength(1);
    expect(json.items[0].needsReview).toBe(false);
    expect(json.items[0].cost).toBeCloseTo(0.5 * 5.5);
    expect(await db.$count(wasteLogs)).toBe(before + 1);
  });

  it("flags low confidence and unknown items for review", async () => {
    const res = await detectHandler(req({ image: IMG }), {
      db,
      provider: fake(async () => [
        { item: "strawberry", category: "produce", estimated_weight_kg: 0.2, confidence: 0.5 },
        { item: "coffee grounds", category: "produce", estimated_weight_kg: 0.1, confidence: 0.95 },
      ]),
    });
    const json = await res.json();
    expect(json.items.map((i: { needsReview: boolean }) => i.needsReview)).toEqual([true, true]);
    expect(json.items[1].ingredientId).toBeNull();
    expect(json.items[1].cost).toBe(0);
  });

  it("logs a peel as a scrap: its own name, no cost, nothing to check", async () => {
    const res = await detectHandler(req({ image: IMG }), {
      db,
      provider: fake(async () => [{ item: "banana peel", category: "produce", estimated_weight_kg: 0.04, confidence: 0.9 }]),
    });
    const [peel] = (await res.json()).items;
    expect(peel).toMatchObject({ label: "Banana peel", ingredientId: null, cost: 0, needsReview: false });
  });

  it("returns an empty list when nothing is detected", async () => {
    const res = await detectHandler(req({ image: IMG }), { db, provider: fake(async () => []) });
    expect(res.status).toBe(200);
    expect((await res.json()).items).toEqual([]);
  });

  it("returns 503 when the vision provider is unavailable", async () => {
    const res = await detectHandler(req({ image: IMG }), {
      db,
      provider: fake(async () => {
        throw new VisionUnavailableError("no key");
      }),
    });
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("vision_unavailable");
  });

  it("returns 400 without an image", async () => {
    const res = await detectHandler(req({}), { db, provider: fake(async () => []) });
    expect(res.status).toBe(400);
  });
});

describe("cartons and spoiled food", () => {
  const one = (o: Record<string, unknown>) => parseDetections(JSON.stringify({ items: [{ item: "Oat milk", category: "milk", confidence: 0.9, hand_visible: true, ...o }] }))[0];

  it("weighs milk as whole cartons", () => {
    expect(one({ count: 2, unit_weight_kg: 1 }).estimated_weight_kg).toBe(2);
  });

  it("asks for whole cartons, never how full they look", () => {
    const p = detectPrompt(["Oat milk"]);
    expect(p).toMatch(/whole containers only, never how full/);
    expect(p).not.toMatch(/how full it is/);
  });

  it("passes on whether the food had gone off", () => {
    expect(one({ item: "Avocado", count: 2, unit_weight_kg: 0.2, spoiled: true }).spoiled).toBe(true);
    expect(one({ count: 1, unit_weight_kg: 1 }).spoiled).toBe(false);
  });
});

describe("weight from pieces, with the hand as a ruler", () => {
  const one = (o: Record<string, unknown>) => parseDetections(JSON.stringify({ items: [{ item: "Bananas", category: "fruit", confidence: 0.9, hand_visible: true, ...o }] }))[0];

  it("multiplies the count by one piece's weight instead of trusting one flat guess", () => {
    expect(one({ count: 3, unit_weight_kg: 0.12, estimated_weight_kg: 0.2 }).estimated_weight_kg).toBeCloseTo(0.36);
    expect(one({ count: 0.5, unit_weight_kg: 0.3 }).estimated_weight_kg).toBeCloseTo(0.15);
  });

  it("reads a part-full carton as its fill times its size", () => {
    expect(one({ item: "Oat milk", count: 0.33, unit_weight_kg: 1 }).estimated_weight_kg).toBeCloseTo(0.33);
  });

  it("falls back to the total when pieces are missing", () => {
    expect(one({ estimated_weight_kg: 0.8 }).estimated_weight_kg).toBeCloseTo(0.8);
    expect(one({})).toBeUndefined();
  });

  it("marks a photo with no hand for checking, since nothing showed the scale", () => {
    expect(one({ count: 2, unit_weight_kg: 0.12, hand_visible: false }).confidence).toBeLessThan(CONFIDENCE_THRESHOLD);
    expect(one({ count: 2, unit_weight_kg: 0.12 }).confidence).toBe(0.9);
  });

  it("asks the model to size food against the hand", () => {
    expect(detectPrompt(["Bananas"])).toMatch(/hand/i);
    expect(detectPrompt(["Bananas"])).toMatch(/8\.5 cm/);
  });
});
