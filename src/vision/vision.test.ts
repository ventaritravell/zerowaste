import { beforeEach, describe, expect, it } from "vitest";
import { createMemoryDb, type Db } from "@/db/client";
import { seed } from "@/db/seed";
import { wasteLogs } from "@/db/schema";
import { matchIngredient } from "./match";
import { VisionUnavailableError, type Detection, type VisionProvider } from "./types";
import { DEFAULT_GEMINI_MODELS, GeminiVision, geminiModelsFrom, parseDetections } from "./gemini";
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

  it("logs a confident tomato with cost", async () => {
    const before = await db.$count(wasteLogs);
    const res = await detectHandler(req({ image: IMG, thumbnail: "t" }), {
      db,
      provider: fake(async () => [{ item: "tomato", category: "produce", estimated_weight_kg: 0.5, confidence: 0.92 }]),
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.items).toHaveLength(1);
    expect(json.items[0].needsReview).toBe(false);
    expect(json.items[0].cost).toBeCloseTo(0.5 * 2.4);
    expect(await db.$count(wasteLogs)).toBe(before + 1);
  });

  it("flags low confidence and unknown items for review", async () => {
    const res = await detectHandler(req({ image: IMG }), {
      db,
      provider: fake(async () => [
        { item: "tomato", category: "produce", estimated_weight_kg: 0.2, confidence: 0.5 },
        { item: "pineapple top", category: "produce", estimated_weight_kg: 0.1, confidence: 0.95 },
      ]),
    });
    const json = await res.json();
    expect(json.items.map((i: { needsReview: boolean }) => i.needsReview)).toEqual([true, true]);
    expect(json.items[1].ingredientId).toBeNull();
    expect(json.items[1].cost).toBe(0);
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
