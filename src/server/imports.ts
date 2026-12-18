import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { deliveries, ingredients, suppliers } from "@/db/schema";
import { isAuthorized, unauthorized } from "@/lib/auth";
import { matchIngredient } from "@/vision/match";
import { VisionUnavailableError, type OrderReader, type OrderSource } from "@/vision/types";
import { currentRestaurant, restaurantIngredients } from "./restaurant";

const DAY = 86_400_000;
/** Past orders older than this don't help next week's prediction. */
const OLDEST_DAYS = 120;
const FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "application/pdf"];

const bad = () => Response.json({ error: "bad_request" }, { status: 400 });
const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const ReadBody = z.union([
  z.object({ text: z.string().min(10).max(400_000) }),
  // data URL; ~4 MB of base64 stays under Vercel's 4.5 MB request limit
  z.object({ file: z.string().max(4_200_000) }),
]);

/** A line the kitchen checks before saving. ingredientId null = a product it doesn't have yet. */
export type ImportLine = {
  date: string;
  name: string;
  kg: number;
  unit: "kg" | "L";
  ingredientId: number | null;
  isNew: boolean;
  pricePerUnit: number | null;
  category: string;
};

function sourceFrom(body: z.infer<typeof ReadBody>): OrderSource | null {
  if ("text" in body) return { text: body.text };
  const m = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(body.file);
  if (!m || !FILE_TYPES.includes(m[1])) return null;
  return { file: { mimeType: m[1], data: m[2] } };
}

/** Reads past orders (WhatsApp chat export, or a Makro ticket / invoice photo or PDF) into lines to check. Writes nothing. */
export async function readOrdersHandler(req: Request, deps: { db: Db; now: Date; reader: OrderReader }): Promise<Response> {
  if (!(await isAuthorized(req))) return unauthorized();
  const parsed = ReadBody.safeParse(await req.json().catch(() => null));
  const source = parsed.success ? sourceFrom(parsed.data) : null;
  if (!source) return bad();
  const rest = await currentRestaurant(deps.db);
  if (!rest) return bad();
  const catalog = await restaurantIngredients(deps.db, rest.id);

  try {
    const read = await deps.reader.readOrders(source, catalog.map((c) => c.name), deps.now);
    const latest = deps.now.getTime() + DAY;
    const oldest = deps.now.getTime() - OLDEST_DAYS * DAY;
    const lines: ImportLine[] = read.flatMap((l) => {
      const t = Date.parse(`${l.date}T12:00:00Z`);
      if (!Number.isFinite(t) || t > latest || t < oldest) return [];
      const match = matchIngredient(l.item, catalog, { strict: true });
      const ing = match ? catalog.find((c) => c.id === match.id)! : null;
      return [
        {
          date: l.date,
          name: ing?.name ?? titleCase(l.item.trim()),
          kg: Math.round(l.quantity * 100) / 100,
          unit: (ing?.unit as "kg" | "L" | undefined) ?? l.unit,
          ingredientId: ing?.id ?? null,
          isNew: !ing,
          pricePerUnit: l.price_per_unit,
          category: l.category || "other",
        },
      ];
    });
    return Response.json({ lines });
  } catch (e) {
    if (e instanceof VisionUnavailableError) {
      console.warn("vision unavailable (import):", e.message);
      return Response.json({ error: "vision_unavailable" }, { status: 503 });
    }
    throw e;
  }
}

const SaveBody = z.object({
  supplierId: z.number().int().positive(),
  lines: z
    .array(
      z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        name: z.string().trim().min(1).max(80),
        kg: z.number().positive().max(10_000),
        unit: z.enum(["kg", "L"]),
        ingredientId: z.number().int().positive().nullable(),
        pricePerUnit: z.number().nonnegative().max(1000).nullable().optional(),
        category: z.string().max(40).optional(),
      }),
    )
    .max(500),
});

/** Saves the checked lines as deliveries from one distributor, adding products the kitchen didn't have yet. */
export async function saveImportHandler(req: Request, { db }: { db: Db; now: Date }): Promise<Response> {
  if (!(await isAuthorized(req))) return unauthorized();
  const parsed = SaveBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad();
  const rest = await currentRestaurant(db);
  if (!rest) return bad();
  const { supplierId, lines } = parsed.data;
  const [sup] = await db
    .select()
    .from(suppliers)
    .where(and(eq(suppliers.id, supplierId), eq(suppliers.restaurantId, rest.id)))
    .limit(1);
  if (!sup) return bad();

  const catalog = await restaurantIngredients(db, rest.id);
  const owned = new Set(catalog.map((c) => c.id));
  if (lines.some((l) => l.ingredientId !== null && !owned.has(l.ingredientId))) return bad();

  const added: string[] = [];
  const rows = [];
  for (const l of lines) {
    let id = l.ingredientId ?? matchIngredient(l.name, catalog, { strict: true })?.id ?? null;
    if (id === null) {
      const [ing] = await db
        .insert(ingredients)
        .values({
          restaurantId: rest.id,
          supplierId: sup.id,
          name: l.name,
          aliases: [],
          category: l.category || "other",
          pricePerKg: l.pricePerUnit ?? 0,
          packSizeKg: 1,
          unit: l.unit,
        })
        .returning();
      catalog.push(ing);
      added.push(ing.name);
      id = ing.id;
    }
    // Madrid morning delivery on the order's date
    rows.push({ restaurantId: rest.id, ingredientId: id, kg: l.kg, deliveredAt: new Date(`${l.date}T08:00:00+01:00`), source: "import" as const });
  }
  if (rows.length) await db.insert(deliveries).values(rows);
  return Response.json({ saved: rows.length, added }, { status: 201 });
}

const PhoneBody = z.object({
  phone: z
    .string()
    .regex(/^\+?[\d\s().-]{6,24}$/)
    .transform((p) => (p.trim().startsWith("+") ? "+" : "") + p.replace(/\D/g, ""))
    .nullable(),
});

/** Saves (or clears) the WhatsApp number orders are sent to. */
export async function supplierPhoneHandler(req: Request, id: number, { db }: { db: Db }): Promise<Response> {
  if (!(await isAuthorized(req))) return unauthorized();
  const parsed = PhoneBody.safeParse(await req.json().catch(() => null));
  const rest = await currentRestaurant(db);
  if (!parsed.success || !rest || !Number.isInteger(id)) return bad();
  const updated = await db
    .update(suppliers)
    .set({ phone: parsed.data.phone })
    .where(and(eq(suppliers.id, id), eq(suppliers.restaurantId, rest.id)))
    .returning({ id: suppliers.id, phone: suppliers.phone });
  return updated.length ? Response.json(updated[0]) : Response.json({ error: "not_found" }, { status: 404 });
}
