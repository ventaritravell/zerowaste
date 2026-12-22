import { z } from "zod";
import {
  CONFIDENCE_THRESHOLD,
  VisionUnavailableError,
  type Detection,
  type Located,
  type CloseUp,
  type LocatedFrame,
  type OrderReader,
  type OrderSource,
  type ReadOrderLine,
  type VisionProvider,
} from "./types";
import { fruitAges, fruitGuide } from "./fruits";
import { calibrateUnitKg } from "./unitWeights";
import type { GenerateContentConfig, GenerateContentParameters, Part } from "@google/genai";

const DetectionSchema = z.object({
  item: z.string().min(1),
  category: z.string(),
  /** Pieces in the shot (may be a fraction: half a mango = 0.5), or whole cartons / tubs / bottles. */
  count: z.number().positive().max(200).optional(),
  /** One whole piece, or the full container in L. */
  unit_weight_kg: z.number().positive().max(25).optional(),
  estimated_weight_kg: z.number().positive().max(50).optional(),
  hand_visible: z.boolean().optional(),
  /** Gone off (brown, mouldy, slimy), not just leftovers: tells "let it spoil" from "bought too much". */
  spoiled: z.boolean().optional(),
  confidence: z.number().min(0).max(1),
});

/** With no hand in the shot nothing shows the scale, so the weight is a guess: send it for checking. */
const NO_HAND_CONFIDENCE = CONFIDENCE_THRESHOLD - 0.05;

/**
 * Weight = pieces × one piece. Models judge "3 bananas, a medium one weighs 120 g" far better
 * than a single total, which came back as ~0.2 kg for almost everything.
 */
function toDetection(d: z.infer<typeof DetectionSchema>): Detection | null {
  const kg = d.count && d.unit_weight_kg ? d.count * calibrateUnitKg(d.item, d.unit_weight_kg) : d.estimated_weight_kg;
  if (!kg || kg > 50) return null;
  const confidence = d.hand_visible === false ? Math.min(d.confidence, NO_HAND_CONFIDENCE) : d.confidence;
  return { item: d.item, category: d.category, estimated_weight_kg: Math.round(kg * 1000) / 1000, confidence, spoiled: d.spoiled === true };
}

/** Parses the model's JSON reply; invalid entries are dropped, invalid JSON yields []. */
export function parseDetections(text: string | undefined): Detection[] {
  if (!text) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  const items = (raw as { items?: unknown })?.items;
  if (!Array.isArray(items)) return [];
  return items.flatMap((i) => {
    const r = DetectionSchema.safeParse(i);
    const d = r.success ? toDetection(r.data) : null;
    return d ? [d] : [];
  });
}

const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          item: { type: "string" },
          category: { type: "string" },
          hand_visible: { type: "boolean" },
          spoiled: { type: "boolean" },
          count: { type: "number" },
          unit_weight_kg: { type: "number" },
          estimated_weight_kg: { type: "number" },
          confidence: { type: "number" },
        },
        required: ["item", "category", "hand_visible", "spoiled", "count", "unit_weight_kg", "estimated_weight_kg", "confidence"],
      },
    },
  },
  required: ["items"],
};

/**
 * How the camera names food. It never sees the shop's stock list: it names whatever food it sees, the
 * way a cook would, and the server checks afterwards whether that is something the shop stocks.
 * Shown the list, a fast model forced anything else onto the nearest product (a grapefruit, "avocado").
 */
const NAME_ANY_FOOD = [
  "Name any food in the world by what it really is: fruit, vegetables, herbs, nuts, bread and pastries, dairy, eggs, meat, fish, rice, pasta, cooked dishes and leftovers.",
  "Use its most specific everyday English name (grapefruit, not citrus; courgette, not vegetable; croissant, not bread; oat milk, not milk), judged only by what you see: colour, skin, shape, size next to the hand, and the flesh when cut.",
  "Name the food alone: \"milk\", not \"milk carton\"; whether it has gone off goes in spoiled, not in the name.",
  "How spoiled food looks, so spoiled is right: a banana skin mostly black, soft and leaking; white, grey-green or blue fuzzy mould on fruit, bread or cheese; wrinkled, shrivelled or sunken skin; dark soft bruises or sunken wet spots; split fruit with fermenting, leaking juice; berries that are mushy, leaking or furry; slimy, yellowed or dark wilted leaves; potatoes that are green or sprouting; milk or yogurt past its date or swollen. A few freckles on a ripe banana, a small bruise, and clean peels, cores and pits are not spoiled.",
  fruitGuide(),
  fruitAges(),
  "Vegetables too: a cucumber is long and thin, at least as long as the hand, green and sometimes dark and warty (long means cucumber, never avocado); a courgette is like it but smooth with a stalk end; a potato is matt beige-brown with eyes (a kiwi is fuzzy and smaller); a sweet potato is long with reddish skin.",
];

export function detectPrompt() {
  return [
    "You are the waste-logging camera of a kitchen. The photo shows food or drink that is being thrown into the bin, usually held in someone's hand.",
    "List each distinct food item being discarded.",
    ...NAME_ANY_FOOD,
    "Weigh it with the hand as a ruler: an adult palm is about 8.5 cm wide and a hand is about 18 cm from wrist to fingertip. Compare the food's size to the hand before you estimate.",
    "count: how many pieces (fractions allowed: half a mango = 0.5, a handful of 12 strawberries = 12). unit_weight_kg: what ONE such piece weighs at the size you see (a banana ≈ 0.12, a strawberry ≈ 0.015, a blueberry ≈ 0.002, a mango ≈ 0.3, a pineapple ≈ 1.2, an orange ≈ 0.2, an apple ≈ 0.18, an avocado ≈ 0.2, a handful of spinach ≈ 0.03). Scale it up or down if the piece is bigger or smaller than usual next to the hand.",
    "Milk, plant milk, yogurt or juice: count whole containers only, never how full they look. A carton going in the bin counts as a full carton. count = number of cartons, tubs or bottles; unit_weight_kg = one full container (a milk carton 1 L, a yogurt tub 0.5 kg, a juice bottle 1 L).",
    "spoiled: true when the food has gone off (brown or black patches, mould, very soft or collapsing, slimy or wilted leaves, an expired carton); false for food that still looks fine, peels, pits and leftovers.",
    "estimated_weight_kg is count × unit_weight_kg. hand_visible says whether a hand is in the photo to size things against.",
    "confidence is 0–1: how sure you are about the item AND the amount.",
    "Peel or whole? Look for flesh. A half, slice or piece that still has its flesh is the fruit itself, with a fraction as its count: a cut orange showing juicy segments is \"orange\", count 0.5, not \"orange peel\"; an unpeeled banana is \"banana\". Say \"<fruit> peel\" (or rind, core, pit, top) only when the flesh is gone and just the empty skin, core or stone is left: limp open banana skins are \"banana peel\", a hollow orange shell is \"orange peel\".",
    "Weigh scraps as scraps: a banana peel ≈ 0.04, an orange peel ≈ 0.06, an apple core ≈ 0.02, an avocado pit ≈ 0.05, a mango pit and skin ≈ 0.07, a pineapple top and rind ≈ 0.5.",
    "Ignore the bin, bags and non-food, and never list the hand itself. If no food is visible, return an empty items array.",
  ].join("\n");
}

/**
 * Tried in order. Google retires model names (the "gemini-flash-latest" alias and gemini-2.5-flash
 * are already gone for new keys), so the camera falls through to the next one instead of failing.
 * Lite models answer in ~1 s; full Flash took ~40 s in testing, too slow for a kitchen bin.
 * 3.1 first: in testing (18 Dec 2026) it answered every frame in 0.7–1 s, while 3.5 often
 * returned "high demand" errors or took up to 9 s.
 */
export const DEFAULT_GEMINI_MODELS = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"];
/** A model that hasn't answered by then is skipped for the next one: a live camera can't wait. */
const MODEL_TIMEOUT_MS = 4000;
/** Reading a month of chat or a long invoice takes longer than naming a tomato. */
const READ_TIMEOUT_MS = 30_000;
/** The newest part of a long chat is enough for a month of orders. */
const MAX_CHAT_CHARS = 60_000;
// Thinking adds seconds and doesn't help name a tomato.
const NO_THINKING = { thinkingLevel: "MINIMAL" } as unknown as GenerateContentConfig["thinkingConfig"];

/** GEMINI_MODEL may hold one model or a comma-separated fallback list. */
export function geminiModelsFrom(env: string | undefined): string[] {
  const list = (env ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.length ? list : DEFAULT_GEMINI_MODELS;
}

type GenerateClient = { models: { generateContent(req: GenerateContentParameters): Promise<{ text?: string }> } };

async function googleClient(apiKey: string): Promise<GenerateClient> {
  const { GoogleGenAI } = await import("@google/genai");
  return new GoogleGenAI({ apiKey });
}

/** Models that said "over quota", and until when: asking again sooner only wastes the wait. */
const resting = new Map<string, number>();
/**
 * Models that lately said "busy" (503) or didn't answer in time. The live view asks the others first
 * for a minute: a busy model often stays busy, and each look that tries it first loses ~0.7 s.
 */
const busy = new Map<string, number>();
const BUSY_MS = 60_000;
/**
 * Whose turn it is for the next live look. Each model has its own per-minute limit at Google, so taking
 * turns doubles how many looks a burst of throws gets before either says "too many".
 */
let turn = 0;

/** How long a "quota exceeded" error asks us to wait, or null for any other error. */
export function quotaWaitMs(message: string): number | null {
  if (!/\b429\b|RESOURCE_EXHAUSTED/.test(message)) return null;
  if (/PerDay/i.test(message)) return 10 * 60_000;
  const s = /retry in ([\d.]+)s|"retryDelay":\s*"([\d.]+)s"/i.exec(message);
  return s ? Math.ceil(Number(s[1] ?? s[2]) * 1000) : 30_000;
}

export class GeminiVision implements VisionProvider, OrderReader {
  constructor(
    private apiKey = process.env.GEMINI_API_KEY,
    private models = geminiModelsFrom(process.env.GEMINI_MODEL),
    private makeClient: (apiKey: string) => Promise<GenerateClient> = googleClient,
    private timeoutMs = MODEL_TIMEOUT_MS,
    /** live view only: how long a model may think before the next one starts beside it */
    private hedgeMs = 2000,
  ) {}

  async detect(jpegBase64: string): Promise<Detection[]> {
    return parseDetections(await this.ask([jpegPart(jpegBase64)], detectPrompt(), RESPONSE_SCHEMA));
  }

  async readOrders(source: OrderSource, catalog: string[], today: Date): Promise<ReadOrderLine[]> {
    const input: Part =
      "text" in source
        ? { text: `PAST ORDERS (chat export):\n${source.text.slice(-MAX_CHAT_CHARS)}` }
        : { inlineData: { mimeType: source.file.mimeType, data: source.file.data } };
    const timeout = Math.max(this.timeoutMs, READ_TIMEOUT_MS);
    return parseOrderLines(await this.ask([input], readOrdersPrompt(catalog, today), ORDER_SCHEMA, timeout));
  }

  async locate(jpegBase64: string, closeUp?: CloseUp): Promise<LocatedFrame> {
    const parts = closeUp ? [jpegPart(jpegBase64), jpegPart(closeUp.jpeg)] : [jpegPart(jpegBase64)];
    const text = await this.race(parts, locatePrompt(closeUp?.box), LOCATE_SCHEMA);
    return { items: parseLocated(text), bin: parseBin(text) };
  }

  /**
   * Like ask, for the live view: when a model is slow, the next one starts beside it instead of after
   * it, and the first answer wins. A busy model then costs ~1 s, not its whole timeout.
   */
  private async race(input: Part[], text: string, schema: object): Promise<string | undefined> {
    const now = Date.now();
    const isBusy = (m: string) => now - (busy.get(m) ?? -Infinity) < BUSY_MS;
    const free = this.models.filter((m) => !isBusy(m));
    const start = free.length ? turn++ % free.length : 0;
    const models = [...free.slice(start), ...free.slice(0, start), ...this.models.filter(isBusy)];
    const settled = models.map(() => {
      let done = () => {};
      const failed = new Promise<void>((r) => (done = r));
      return { failed, done };
    });
    let won = false;
    const attempts = models.map(async (model, i) => {
      if (i > 0) await Promise.race([settled[i - 1].failed, new Promise((r) => setTimeout(r, i * this.hedgeMs))]);
      if (won) throw new VisionUnavailableError("already answered");
      try {
        const out = await this.ask(input, text, schema, this.timeoutMs, [model]);
        won = true;
        busy.delete(model);
        return out;
      } catch (e) {
        if (!(e instanceof VisionUnavailableError && /over quota|already answered/.test(e.message))) busy.set(model, Date.now());
        settled[i].done();
        throw e;
      }
    });
    try {
      return await Promise.any(attempts);
    } catch (e) {
      const all = ((e as AggregateError).errors ?? [e]) as VisionUnavailableError[];
      const waits = all.map((x) => x.retryAfterMs);
      throw new VisionUnavailableError(all.map((x) => x.message).join(" | "), waits.every((w) => w !== undefined) ? Math.min(...(waits as number[])) : undefined);
    }
  }

  /** Input parts + instruction → JSON text, trying each model in turn. */
  private async ask(input: Part[], text: string, schema: object, timeoutMs = this.timeoutMs, models = this.models): Promise<string | undefined> {
    if (!this.apiKey) throw new VisionUnavailableError("GEMINI_API_KEY is not set");
    const ai = await this.makeClient(this.apiKey);
    const errors: string[] = [];
    const waits: number[] = [];
    for (const model of models) {
      const rest = (resting.get(model) ?? 0) - Date.now();
      if (rest > 0) {
        waits.push(rest);
        errors.push(`${model}: over quota for ${Math.ceil(rest / 1000)} s more`);
        continue;
      }
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), timeoutMs);
      try {
        const res = await ai.models.generateContent({
          model,
          contents: [{ role: "user", parts: [...input, { text }] }],
          config: {
            responseMimeType: "application/json",
            responseJsonSchema: schema,
            temperature: 0.1,
            thinkingConfig: NO_THINKING,
            abortSignal: abort.signal,
          },
        });
        return res.text;
      } catch (e) {
        const wait = e instanceof Error ? quotaWaitMs(e.message) : null;
        if (wait !== null) {
          resting.set(model, Date.now() + wait);
          waits.push(wait);
        }
        errors.push(`${model}: ${abort.signal.aborted ? `no answer in ${timeoutMs} ms` : e instanceof Error ? e.message : String(e)}`);
      } finally {
        clearTimeout(timer);
      }
    }
    // every model is over its limit: say when the first is back
    throw new VisionUnavailableError(errors.join(" | "), waits.length === models.length ? Math.min(...waits) : undefined);
  }
}

const LOCATE_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          item: { type: "string" },
          box_2d: { type: "array", items: { type: "number" } },
          confidence: { type: "number" },
          count: { type: "number" },
          unit_weight_kg: { type: "number" },
          in_bin: { type: "boolean" },
          spoiled: { type: "boolean" },
        },
        required: ["item", "box_2d", "confidence", "count", "unit_weight_kg", "in_bin", "spoiled"],
      },
    },
    bin_box_2d: { type: "array", items: { type: "number" } },
  },
  required: ["items", "bin_box_2d"],
};

function locatePrompt(close?: CloseUp["box"]) {
  const k = (n: number) => Math.round(n * 1000);
  return [
    "This is a live frame from a camera over a kitchen's waste bin.",
    ...(close
      ? [
          `The second picture is a sharp close-up of the first picture's area x ${k(close.x)}–${k(close.x + close.w)}, y ${k(close.y)}–${k(close.y + close.h)} (0–1000 scale). It is cut where the app last followed a food, so it can miss. When it shows a food, that food is in the first picture too: name it and judge spoiled from the close-up, which shows the skin, stem, fuzz, seeds, dark speckles and mould the first picture is too small for. When it shows only table, bin or background, ignore it. Every box_2d, in_bin and bin_box_2d is on the first picture. Blur, blocky squares and purple or green colour fringes are the camera, not the food: only mould, rot, black or brown patches on the food itself mean spoiled.`,
        ]
      : []),
    "Peel or whole? Look for flesh. A half, slice or piece that still has its flesh is the fruit itself, with a fraction as its count: a cut orange showing juicy segments is \"orange\", count 0.5, not \"orange peel\"; an unpeeled banana is \"banana\". Say \"<fruit> peel\" (or rind, core, pit, top) only when the flesh is gone and just the empty skin, core or stone is left: limp open banana skins are \"banana peel\", a hollow orange shell is \"orange peel\".",
    "Scraps get their own box too. One piece weighs: a banana peel ≈ 0.04, an orange peel ≈ 0.06, an apple core ≈ 0.02, an avocado pit ≈ 0.05.",
    "Find every distinct food (a pile of the same fruit is one item with one box) and name what it really is.",
    ...NAME_ANY_FOOD,
    "count: how many pieces are in the box (fractions allowed: half a mango = 0.5). unit_weight_kg: what ONE piece weighs at the size you see, using a hand as a ruler when one is in the shot (a banana ≈ 0.12, a strawberry ≈ 0.015, a mango ≈ 0.3, an orange ≈ 0.2, an apple ≈ 0.18, a lemon ≈ 0.1, an avocado ≈ 0.2, a handful of spinach ≈ 0.03, a milk carton = 1).",
    "box_2d is [ymin, xmin, ymax, xmax] scaled 0–1000. confidence is 0–1.",
    "The box hugs the food only: not the hand holding it, not the arm, not the bin.",
    "in_bin: true when the food already lies inside the bin; false while a hand holds it or it is outside. spoiled: true when it has gone off (mould, brown or black patches, slimy).",
    "bin_box_2d: the waste bin's container, rim to base, without its raised lid, on the same scale. No bin in view → empty array.",
    "Ignore hands, people, bags, packaging and anything that is not food. No food visible → empty items array.",
  ].join("\n");
}

const LocatedSchema = z.object({
  item: z.string().min(1),
  box_2d: z.array(z.number()).length(4),
  confidence: z.number().min(0).max(1),
  count: z.number().optional(),
  unit_weight_kg: z.number().optional(),
  in_bin: z.boolean().optional(),
  spoiled: z.boolean().optional(),
});

/** The bin's own box, or null when the model saw none. */
export function parseBin(text: string | undefined): LocatedFrame["bin"] {
  try {
    const b = (JSON.parse(text ?? "") as { bin_box_2d?: unknown })?.bin_box_2d;
    if (!Array.isArray(b) || b.length !== 4 || !b.every((n) => typeof n === "number")) return null;
    const [y0, x0, y1, x1] = b.map((n) => Math.min(1000, Math.max(0, n)));
    return y1 > y0 && x1 > x0 ? [y0, x0, y1, x1] : null;
  } catch {
    return null;
  }
}

/** Parses Gemini's located items; boxes are clamped to 0–1000 and must have positive size. */
export function parseLocated(text: string | undefined): Located[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text ?? "");
  } catch {
    return [];
  }
  const items = (raw as { items?: unknown })?.items;
  if (!Array.isArray(items)) return [];
  return items.flatMap((i) => {
    const r = LocatedSchema.safeParse(i);
    if (!r.success) return [];
    const [y0, x0, y1, x1] = r.data.box_2d.map((n) => Math.min(1000, Math.max(0, n)));
    if (y1 <= y0 || x1 <= x0) return [];
    const { count } = r.data;
    const unit = r.data.unit_weight_kg && r.data.unit_weight_kg > 0 ? calibrateUnitKg(r.data.item, r.data.unit_weight_kg) : undefined;
    const kg = count && unit && count > 0 && unit > 0 && count * unit <= 50 ? Math.round(count * unit * 1000) / 1000 : null;
    return [{ item: r.data.item, box: [y0, x0, y1, x1] as Located["box"], confidence: r.data.confidence, kg, inBin: r.data.in_bin === true, spoiled: r.data.spoiled === true }];
  });
}

const jpegPart = (data: string): Part => ({ inlineData: { mimeType: "image/jpeg", data } });

const ORDER_SCHEMA = {
  type: "object",
  properties: {
    lines: {
      type: "array",
      items: {
        type: "object",
        properties: {
          date: { type: "string" },
          item: { type: "string" },
          quantity: { type: "number" },
          unit: { type: "string", enum: ["kg", "L"] },
          price_per_unit: { type: ["number", "null"] },
          category: { type: "string" },
        },
        required: ["date", "item", "quantity", "unit", "price_per_unit", "category"],
      },
    },
  },
  required: ["lines"],
};

function readOrdersPrompt(catalog: string[], today: Date) {
  return [
    "These are a smoothie bar's past orders from its distributor: a WhatsApp chat export, or a photo or PDF of a Metro ticket or a supplier invoice.",
    `Today is ${today.toISOString().slice(0, 10)}. The shop's products are: ${catalog.join(", ")}.`,
    "List every product the shop ordered or received, one line per product per order.",
    "date: the order or delivery date as YYYY-MM-DD. Chat dates like 04/12/2026 are day/month/year. A ticket has one date for all its lines.",
    "item: the product's name from the list above when it really is that product; otherwise a short plain name (\"oat milk\", not \"milk\").",
    "quantity and unit: convert to kg, or L for liquids. Turn boxes, crates, packs, bunches or pieces into kg using typical weights (a box of bananas ≈ 18 kg, a dozen eggs ≈ 0.7 kg, a brick of milk = 1 L).",
    "price_per_unit: € per kg or per L when the price is shown, else null. category: produce, dairy, meat, fish, seafood, bakery, dry goods, drinks or other.",
    "Skip greetings, questions, cancelled or corrected items (keep only the final amount), prices without a product, and the delivery fee.",
  ].join("\n");
}

const OrderLineSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  item: z.string().min(1).max(80),
  quantity: z.number().positive().max(10_000),
  unit: z.enum(["kg", "L"]),
  price_per_unit: z.number().nonnegative().max(1000).nullable(),
  category: z.string().max(40),
});

/** Parses the model's order lines; malformed lines are dropped, invalid JSON yields []. */
export function parseOrderLines(text: string | undefined): ReadOrderLine[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text ?? "");
  } catch {
    return [];
  }
  const lines = (raw as { lines?: unknown })?.lines;
  if (!Array.isArray(lines)) return [];
  return lines.flatMap((l) => {
    const r = OrderLineSchema.safeParse(l);
    return r.success ? [r.data] : [];
  });
}
