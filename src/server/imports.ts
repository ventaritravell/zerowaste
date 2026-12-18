import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { deliveries, ingredients, suppliers, type Ingredient, type Supplier } from "@/db/schema";
import { isAuthorized, unauthorized } from "@/lib/auth";
import { matchIngredient } from "@/vision/match";
import { VisionUnavailableError, type OrderReader, type OrderSource, type ReadOrderLine } from "@/vision/types";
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

/** Matches what the AI read to the shop's products; drops dates in the future or too old to matter. */
export function toImportLines(read: ReadOrderLine[], catalog: Ingredient[], now: Date): ImportLine[] {
  const latest = now.getTime() + DAY * 7; // a chat often announces next week's delivery
  const oldest = now.getTime() - OLDEST_DAYS * DAY;
  return read.flatMap((l) => {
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
}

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
    return Response.json({ lines: toImportLines(read, catalog, deps.now) });
  } catch (e) {
    if (e instanceof VisionUnavailableError) {
      console.warn("vision unavailable (import):", e.message);
      return Response.json({ error: "vision_unavailable" }, { status: 503 });
    }
    throw e;
  }
}

export const LineSchema = z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        name: z.string().trim().min(1).max(80),
        kg: z.number().positive().max(10_000),
        unit: z.enum(["kg", "L"]),
        ingredientId: z.number().int().positive().nullable(),
        pricePerUnit: z.number().nonnegative().max(1000).nullable().optional(),
        category: z.string().max(40).optional(),
      });
type SaveLine = z.infer<typeof LineSchema>;

const SaveBody = z.object({
  supplierId: z.number().int().positive(),
  lines: z.array(LineSchema).max(500),
});

/** The shop's supplier with this id, or null. */
export async function ownSupplier(db: Db, restaurantId: number, supplierId: number): Promise<Supplier | null> {
  const [sup] = await db
    .select()
    .from(suppliers)
    .where(and(eq(suppliers.id, supplierId), eq(suppliers.restaurantId, restaurantId)))
    .limit(1);
  return sup ?? null;
}

/**
 * Saves checked lines as deliveries from one distributor, adding products the shop didn't have yet.
 * Returns null when a line names a product of another shop.
 */
export async function saveLines(db: Db, restaurantId: number, sup: Supplier, lines: SaveLine[]): Promise<{ saved: number; added: string[] } | null> {
  const catalog = await restaurantIngredients(db, restaurantId);
  const owned = new Set(catalog.map((c) => c.id));
  if (lines.some((l) => l.ingredientId !== null && !owned.has(l.ingredientId))) return null;

  const added: string[] = [];
  const rows = [];
  for (const l of lines) {
    let id = l.ingredientId ?? matchIngredient(l.name, catalog, { strict: true })?.id ?? null;
    if (id === null) {
      const [ing] = await db
        .insert(ingredients)
        .values({
          restaurantId,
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
    rows.push({ restaurantId, ingredientId: id, kg: l.kg, deliveredAt: new Date(`${l.date}T08:00:00+01:00`), source: "import" as const });
  }
  if (rows.length) await db.insert(deliveries).values(rows);
  return { saved: rows.length, added };
}

/** Saves the checked lines from an import. */
export async function saveImportHandler(req: Request, { db }: { db: Db; now: Date }): Promise<Response> {
  if (!(await isAuthorized(req))) return unauthorized();
  const parsed = SaveBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return bad();
  const rest = await currentRestaurant(db);
  if (!rest) return bad();
  const sup = await ownSupplier(db, rest.id, parsed.data.supplierId);
  if (!sup) return bad();
  const result = await saveLines(db, rest.id, sup, parsed.data.lines);
  return result ? Response.json(result, { status: 201 }) : bad();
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
