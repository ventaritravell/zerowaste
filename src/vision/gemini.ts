import { z } from "zod";
import { VisionUnavailableError, type Detection, type VisionProvider } from "./types";

const DetectionSchema = z.object({
  item: z.string().min(1),
  category: z.string(),
  estimated_weight_kg: z.number().positive().max(50),
  confidence: z.number().min(0).max(1),
});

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
    return r.success ? [r.data] : [];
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
          estimated_weight_kg: { type: "number" },
          confidence: { type: "number" },
        },
        required: ["item", "category", "estimated_weight_kg", "confidence"],
      },
    },
  },
  required: ["items"],
};

function prompt(catalog: string[]) {
  return [
    "You are the waste-logging camera of a restaurant kitchen. The photo shows food that is being thrown into the kitchen bin.",
    `The restaurant's ingredient catalog is: ${catalog.join(", ")}.`,
    "List each distinct food item being discarded. Use the catalog name when the item matches one; otherwise give a short plain name.",
    "Estimate the weight in kilograms from visible size (a medium tomato ≈ 0.12 kg, a lettuce head ≈ 0.5 kg, a baguette ≈ 0.25 kg).",
    "confidence is 0–1: how sure you are about the item AND the weight.",
    "Ignore hands, the bin, bags, packaging and non-food. If no food is visible, return an empty items array.",
  ].join("\n");
}

export class GeminiVision implements VisionProvider {
  constructor(
    private apiKey = process.env.GEMINI_API_KEY,
    private model = process.env.GEMINI_MODEL || "gemini-flash-latest",
  ) {}

  async detect(jpegBase64: string, catalog: string[]): Promise<Detection[]> {
    if (!this.apiKey) throw new VisionUnavailableError("GEMINI_API_KEY is not set");
    const { GoogleGenAI } = await import("@google/genai");
    const ai = new GoogleGenAI({ apiKey: this.apiKey });
    try {
      const res = await ai.models.generateContent({
        model: this.model,
        contents: [
          {
            role: "user",
            parts: [{ inlineData: { mimeType: "image/jpeg", data: jpegBase64 } }, { text: prompt(catalog) }],
          },
        ],
        config: { responseMimeType: "application/json", responseJsonSchema: RESPONSE_SCHEMA, temperature: 0.1 },
      });
      return parseDetections(res.text);
    } catch (e) {
      throw new VisionUnavailableError(e instanceof Error ? e.message : String(e));
    }
  }
}
