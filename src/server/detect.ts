import { z } from "zod";
import type { Db } from "@/db/client";
import { wasteLogs } from "@/db/schema";
import { isScrap, matchIngredient } from "@/vision/match";
import { CONFIDENCE_THRESHOLD, VisionUnavailableError, type VisionProvider } from "@/vision/types";
import { currentRestaurant, restaurantIngredients } from "./restaurant";

const Body = z.object({
  image: z.string().min(100).max(4_000_000),
  thumbnail: z.string().max(200_000).optional(),
});

export type DetectedItem = {
  logId: number;
  label: string;
  kg: number;
  cost: number;
  confidence: number;
  ingredientId: number | null;
  needsReview: boolean;
  spoiled: boolean;
};

const stripDataUrl = (s: string) => s.replace(/^data:image\/\w+;base64,/, "");

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export async function detectHandler(req: Request, deps: { db: Db; provider: VisionProvider }): Promise<Response> {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "bad_request" }, { status: 400 });

  const { db, provider } = deps;
  const rest = await currentRestaurant(db);
  if (!rest) return Response.json({ error: "no_restaurant" }, { status: 500 });
  const catalog = await restaurantIngredients(db, rest.id);

  let detections;
  try {
    detections = await provider.detect(stripDataUrl(parsed.data.image), catalog.map((c) => c.name));
  } catch (e) {
    if (e instanceof VisionUnavailableError) {
      console.warn("vision unavailable:", e.message);
      return Response.json({ error: "vision_unavailable" }, { status: 503 });
    }
    throw e;
  }

  const items: DetectedItem[] = [];
  for (const d of detections) {
    // a banana peel is a scrap for the compost, not a banana thrown away: no ingredient, no cost
    const scrap = isScrap(d.item);
    const match = scrap ? null : matchIngredient(d.item, catalog);
    const ing = match ? catalog.find((c) => c.id === match.id)! : null;
    const kg = Math.round(d.estimated_weight_kg * 1000) / 1000;
    const cost = ing ? kg * ing.pricePerKg : 0;
    const [row] = await db
      .insert(wasteLogs)
      .values({
        restaurantId: rest.id,
        ingredientId: ing?.id ?? null,
        label: ing?.name ?? titleCase(d.item),
        kg,
        cost,
        confidence: d.confidence,
        source: "vision",
        predictedLabel: d.item,
        predictedKg: kg,
        spoiled: d.spoiled === true,
        thumbnail: parsed.data.thumbnail ?? null,
      })
      .returning({ id: wasteLogs.id });
    items.push({
      logId: row.id,
      label: ing?.name ?? titleCase(d.item),
      kg,
      cost,
      confidence: d.confidence,
      ingredientId: ing?.id ?? null,
      needsReview: d.confidence < CONFIDENCE_THRESHOLD || (!ing && !scrap),
      spoiled: d.spoiled === true,
    });
  }
  return Response.json({ items });
}
