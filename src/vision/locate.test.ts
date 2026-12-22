import { beforeEach, describe, expect, it } from "vitest";
import { createMemoryDb, type Db } from "@/db/client";
import { seed } from "@/db/seed";
import { wasteLogs } from "@/db/schema";
import { GeminiVision, parseBin, parseLocated, quotaWaitMs } from "./gemini";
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
    expect(parseLocated(text)).toEqual([{ item: "tomato", box: [100, 200, 300, 400], confidence: 0.9, kg: null, inBin: false, spoiled: false }]);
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

describe("parseBin", () => {
  it("reads the bin's box, and says null when there is none", () => {
    expect(parseBin('{"items":[],"bin_box_2d":[300,400,900,1010]}')).toEqual([300, 400, 900, 1000]);
    expect(parseBin('{"items":[],"bin_box_2d":[]}')).toBeNull();
    expect(parseBin('{"items":[],"bin_box_2d":[9,9,1,1]}')).toBeNull();
    expect(parseBin("nope")).toBeNull();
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
    expect((await v.locate("img")).items).toHaveLength(1);
    expect(tried).toEqual(["gone", "good"]);
  });
});

describe("GeminiVision.locate under load", () => {
  it("doesn't wait for a stuck model: the next one starts beside it and the first answer wins", async () => {
    const v = new GeminiVision(
      "k",
      ["stuck", "quick"],
      async () => ({
        models: {
          generateContent: ({ model }: { model: string }) =>
            new Promise((ok) => setTimeout(() => ok({ text: '{"items":[],"bin_box_2d":[0,0,500,500]}' }), model === "stuck" ? 3000 : 5)),
        },
      }),
      4000,
      20,
    );
    const t = Date.now();
    expect((await v.locate("img")).bin).toEqual([0, 0, 500, 500]);
    expect(Date.now() - t).toBeLessThan(1000);
  });

  it("takes turns between the models, so each look costs one request", async () => {
    const tried: string[] = [];
    const v = new GeminiVision("k", ["turn-a", "turn-b"], async () => ({
      models: { generateContent: async ({ model }: { model: string }) => (tried.push(model), { text: '{"items":[]}' }) },
    }), 4000, 1000);
    for (let i = 0; i < 4; i++) await v.locate("img");
    expect(tried).toHaveLength(4); // one request per look
    expect(tried[0]).not.toBe(tried[1]);
    expect(tried[2]).toBe(tried[0]);
    expect(tried[3]).toBe(tried[1]);
  });

  it("asks the model that answered first next time, while the other one is busy", async () => {
    const tried: string[] = [];
    const v = new GeminiVision("k", ["busy-first", "fine-second"], async () => ({
      models: {
        generateContent: async ({ model }: { model: string }) => {
          tried.push(model);
          if (model === "busy-first") throw new Error('{"error":{"code":503,"message":"This model is currently experiencing high demand."}}');
          return { text: '{"items":[]}' };
        },
      },
    }), 4000, 1000);
    await v.locate("img");
    expect(tried).toEqual(["busy-first", "fine-second"]);
    tried.length = 0;
    await v.locate("img");
    expect(tried).toEqual(["fine-second"]);
  });

  it("sends a close-up after the whole picture, and says which part of it the close-up shows", async () => {
    let sent: { parts: { inlineData?: { data: string }; text?: string }[] }[] = [];
    const v = new GeminiVision("k", ["m"], async () => ({
      models: {
        generateContent: async (r: { contents?: unknown }) => {
          sent = r.contents as typeof sent;
          return { text: '{"items":[]}' };
        },
      },
    }));
    await v.locate("WHOLE", { jpeg: "CLOSE", box: { x: 0.4, y: 0.25, w: 0.2, h: 0.5 } });
    const parts = sent[0].parts;
    expect(parts.filter((p) => p.inlineData).map((p) => p.inlineData!.data)).toEqual(["WHOLE", "CLOSE"]);
    const text = parts.map((p) => p.text ?? "").join("\n");
    expect(text).toMatch(/second picture is a sharp close-up/);
    expect(text).toMatch(/x 400–600, y 250–750/);
  });

  it("says unavailable only when every model failed", async () => {
    const v = new GeminiVision("k", ["a", "b"], async () => ({ models: { generateContent: async () => { throw new Error("busy"); } } }), 4000, 5);
    await expect(v.locate("img")).rejects.toBeInstanceOf(VisionUnavailableError);
  });
});

describe("over quota", () => {
  it("reads how long to wait, and leaves other errors alone", () => {
    expect(quotaWaitMs('{"code":429,"message":"Please retry in 21.9s."}')).toBe(21_900);
    expect(quotaWaitMs('{"code":429,"quotaId":"GenerateRequestsPerDay-FreeTier"}')).toBe(600_000);
    expect(quotaWaitMs("503 overloaded")).toBeNull();
  });

  it("stops asking a model that is over its limit, and says when it is back", async () => {
    let calls = 0;
    const v = new GeminiVision("k", ["limited-model"], async () => ({
      models: { generateContent: async () => { calls++; throw new Error('{"code":429,"message":"Please retry in 20s."}'); } },
    }));
    await expect(v.locate("img")).rejects.toMatchObject({ retryAfterMs: 20_000 });
    await expect(v.detect("img")).rejects.toBeInstanceOf(VisionUnavailableError);
    expect(calls).toBe(1);
  });
});

const req = (body: unknown) =>
  new Request("http://x/api/identify", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const IMG = "a".repeat(200);
const provider = (fn: () => Promise<Located[]>): VisionProvider => ({ detect: async () => [], locate: async () => ({ items: await fn(), bin: [500, 250, 1000, 750] }) });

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
    const { items, bin } = await res.json();
    expect(bin).toEqual({ x: 0.25, y: 0.5, w: 0.5, h: 0.5 });
    expect(items).toEqual([
      { name: "Strawberries", inCatalog: true, x: 0.2, y: 0.1, w: 0.4, h: 0.2, confidence: 0.9, kg: null, inBin: false, spoiled: false },
      { name: "Pomegranate", inCatalog: false, x: 0, y: 0, w: 1, h: 1, confidence: 0.7, kg: 0.3, inBin: false, spoiled: false },
      // a different food that only shares a word with a catalog item keeps its own name
      { name: "Coconut milk", inCatalog: false, x: 0, y: 0, w: 0.5, h: 0.5, confidence: 0.8, kg: null, inBin: false, spoiled: false },
    ]);
    expect((await db.select().from(wasteLogs)).length).toBe(before);
  });

  it("passes the close-up to the AI when the camera sends one", async () => {
    let got: unknown = null;
    const p: VisionProvider = { detect: async () => [], locate: async (_img, close) => ((got = close), { items: [], bin: null }) };
    const res = await identifyHandler(req({ image: IMG, closeUp: { image: "data:image/jpeg;base64," + IMG, box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } } }), { db, provider: p });
    expect(res.status).toBe(200);
    expect(got).toEqual({ jpeg: IMG, box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } });
    await identifyHandler(req({ image: IMG }), { db, provider: p });
    expect(got).toBe(undefined);
  });

  it("returns 503 when the AI is unavailable and 400 without an image", async () => {
    const down = provider(async () => {
      throw new VisionUnavailableError("down");
    });
    expect((await identifyHandler(req({ image: IMG }), { db, provider: down })).status).toBe(503);
    expect((await identifyHandler(req({}), { db, provider: down })).status).toBe(400);
  });
});
