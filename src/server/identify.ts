import { z } from "zod";
import type { Db } from "@/db/client";
import { isScrap, matchIngredient } from "@/vision/match";
import { VisionUnavailableError, type VisionProvider } from "@/vision/types";
import { currentRestaurant, restaurantIngredients } from "./restaurant";

const Unit = z.number().min(0).max(1);
const Body = z.object({
  image: z.string().min(100).max(1_500_000),
  /** a sharp close-up of the food being followed, cut from the camera's full-size picture */
  closeUp: z.object({ image: z.string().min(100).max(800_000), box: z.object({ x: Unit, y: Unit, w: Unit, h: Unit }) }).optional(),
});

/** Box on a 0–1 grid of the frame that was sent. */
export type IdentifiedItem = { name: string; inCatalog: boolean; x: number; y: number; w: number; h: number; confidence: number; kg: number | null; inBin: boolean; spoiled: boolean };

const stripDataUrl = (s: string) => s.replace(/^data:image\/\w+;base64,/, "");
const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Names and places the food in one camera frame for the live on-screen tags. Writes nothing. */
export async function identifyHandler(req: Request, deps: { db: Db; provider: VisionProvider }): Promise<Response> {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "bad_request" }, { status: 400 });
  const { db, provider } = deps;
  if (!provider.locate) return Response.json({ error: "vision_unavailable" }, { status: 503 });

  const rest = await currentRestaurant(db);
  if (!rest) return Response.json({ error: "no_restaurant" }, { status: 500 });
  const catalog = await restaurantIngredients(db, rest.id);

  try {
    const close = parsed.data.closeUp;
    const { items: found, bin } = await provider.locate(
      stripDataUrl(parsed.data.image),
      close ? { jpeg: stripDataUrl(close.image), box: close.box } : undefined,
    );
    const items: IdentifiedItem[] = found.map((f) => {
      // whole names only: "coconut milk" is not the shop's milk, "blood orange juice" is not Oranges
      const match = isScrap(f.item) ? null : matchIngredient(f.item, catalog, { strict: true });
      const [y0, x0, y1, x1] = f.box.map((n) => n / 1000);
      return {
        name: match ? catalog.find((c) => c.id === match.id)!.name : titleCase(f.item),
        inCatalog: !!match,
        x: x0,
        y: y0,
        w: Math.round((x1 - x0) * 1000) / 1000,
        h: Math.round((y1 - y0) * 1000) / 1000,
        confidence: f.confidence,
        kg: f.kg ?? null,
        inBin: f.inBin === true,
        spoiled: f.spoiled === true,
      };
    });
    const [y0, x0, y1, x1] = (bin ?? [0, 0, 0, 0]).map((n) => n / 1000);
    return Response.json({ items, bin: bin ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null });
  } catch (e) {
    if (e instanceof VisionUnavailableError) {
      console.warn("vision unavailable (identify):", e.message);
      return Response.json({ error: "vision_unavailable", retryAfterMs: e.retryAfterMs ?? null }, { status: 503 });
    }
    throw e;
  }
}
