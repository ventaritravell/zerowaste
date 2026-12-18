import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { deliveries, ingredients, orders, suppliers, wasteLogs } from "@/db/schema";
import { getForecast } from "@/db/queries";
import { atWeekTime, shiftWeek } from "@/domain/week";
import { COOKIE, isAuthorized, passToken, unauthorized } from "@/lib/auth";
import { currentRestaurant } from "./restaurant";

type Deps = { db: Db; now: Date };

const bad = () => Response.json({ error: "bad_request" }, { status: 400 });
const body = (req: Request) => req.json().catch(() => null);

const WasteBody = z.object({ ingredientId: z.number().int().positive(), kg: z.number().positive().max(100) });
const DeliveryBody = WasteBody.extend({ kg: z.number().positive().max(10_000), deliveredAt: z.string().datetime({ offset: true }).optional() });

export async function loginHandler(req: Request): Promise<Response> {
  const parsed = z.object({ passcode: z.string() }).safeParse(await body(req));
  const pass = process.env.KITCHEN_PASSCODE;
  if (!pass && process.env.NODE_ENV === "production") return Response.json({ error: "passcode_not_configured" }, { status: 503 });
  if (!parsed.success) return bad();
  if (pass && parsed.data.passcode !== pass) return unauthorized();
  const res = Response.json({ ok: true });
  const token = await passToken(pass ?? "");
  res.headers.append(
    "set-cookie",
    `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`,
  );
  return res;
}

async function ingredientFor(db: Db, restaurantId: number, id: number) {
  const [ing] = await db
    .select()
    .from(ingredients)
    .where(and(eq(ingredients.id, id), eq(ingredients.restaurantId, restaurantId)))
    .limit(1);
  return ing ?? null;
}

export async function manualWasteHandler(req: Request, { db, now }: Deps): Promise<Response> {
  if (!(await isAuthorized(req))) return unauthorized();
  const parsed = WasteBody.safeParse(await body(req));
  if (!parsed.success) return bad();
  const rest = await currentRestaurant(db);
  const ing = rest && (await ingredientFor(db, rest.id, parsed.data.ingredientId));
  if (!rest || !ing) return bad();
  const [row] = await db
    .insert(wasteLogs)
    .values({
      restaurantId: rest.id,
      ingredientId: ing.id,
      label: ing.name,
      kg: parsed.data.kg,
      cost: parsed.data.kg * ing.pricePerKg,
      source: "manual",
      loggedAt: now,
    })
    .returning({ id: wasteLogs.id, cost: wasteLogs.cost });
  return Response.json(row, { status: 201 });
}

export async function correctWasteHandler(req: Request, id: number, { db }: Deps): Promise<Response> {
  if (!(await isAuthorized(req))) return unauthorized();
  const parsed = WasteBody.safeParse(await body(req));
  if (!parsed.success || !Number.isInteger(id)) return bad();
  const rest = await currentRestaurant(db);
  const ing = rest && (await ingredientFor(db, rest.id, parsed.data.ingredientId));
  if (!rest || !ing) return bad();
  const updated = await db
    .update(wasteLogs)
    .set({ ingredientId: ing.id, label: ing.name, kg: parsed.data.kg, cost: parsed.data.kg * ing.pricePerKg, corrected: true })
    .where(and(eq(wasteLogs.id, id), eq(wasteLogs.restaurantId, rest.id)))
    .returning({ id: wasteLogs.id, cost: wasteLogs.cost });
  if (!updated.length) return Response.json({ error: "not_found" }, { status: 404 });
  return Response.json(updated[0]);
}

export async function deleteWasteHandler(req: Request, id: number, { db }: Deps): Promise<Response> {
  if (!(await isAuthorized(req))) return unauthorized();
  const rest = await currentRestaurant(db);
  if (!rest || !Number.isInteger(id)) return bad();
  const gone = await db
    .delete(wasteLogs)
    .where(and(eq(wasteLogs.id, id), eq(wasteLogs.restaurantId, rest.id)))
    .returning({ id: wasteLogs.id });
  return gone.length ? Response.json({ ok: true }) : Response.json({ error: "not_found" }, { status: 404 });
}

export async function deliveryHandler(req: Request, { db, now }: Deps): Promise<Response> {
  if (!(await isAuthorized(req))) return unauthorized();
  const parsed = DeliveryBody.safeParse(await body(req));
  if (!parsed.success) return bad();
  const rest = await currentRestaurant(db);
  const ing = rest && (await ingredientFor(db, rest.id, parsed.data.ingredientId));
  if (!rest || !ing) return bad();
  const [row] = await db
    .insert(deliveries)
    .values({
      restaurantId: rest.id,
      ingredientId: ing.id,
      kg: parsed.data.kg,
      deliveredAt: parsed.data.deliveredAt ? new Date(parsed.data.deliveredAt) : now,
      source: "manual",
    })
    .returning({ id: deliveries.id });
  return Response.json(row, { status: 201 });
}

/** Drafts next week's order per supplier from the monthly prediction (4 weeks of orders vs. what the bin camera saw). */
export async function generateOrdersHandler(req: Request, { db, now }: Deps): Promise<Response> {
  if (!(await isAuthorized(req))) return unauthorized();
  const rest = await currentRestaurant(db);
  if (!rest) return bad();
  const forecast = await getForecast(db, rest.id, now);
  const nextWeek = shiftWeek(now, 1);
  const sups = await db.select().from(suppliers).where(eq(suppliers.restaurantId, rest.id));

  await db.delete(orders).where(and(eq(orders.restaurantId, rest.id), eq(orders.status, "draft")));
  const booked = await db
    .select({ supplierId: orders.supplierId })
    .from(orders)
    .where(and(eq(orders.restaurantId, rest.id), eq(orders.status, "accepted"), eq(orders.weekStart, nextWeek)));
  const done = new Set(booked.map((b) => b.supplierId));
  const created = [];
  for (const s of sups) {
    if (done.has(s.id)) continue; // already booked for next week; a second order would double the delivery
    const lines = forecast
      .filter((f) => f.supplierId === s.id)
      .map((f) => ({
        ingredientId: f.ingredientId,
        name: f.name,
        lastWeekKg: f.usualKg,
        wasteRate: f.wasteRate,
        nextKg: f.nextKg,
        savedKg: Math.max(0, Math.round((f.usualKg - f.nextKg) * 100) / 100),
        unit: f.unit,
        reasons: f.reasons,
      }));
    if (!lines.length) continue;
    const [o] = await db
      .insert(orders)
      .values({ restaurantId: rest.id, supplierId: s.id, weekStart: nextWeek, lines, status: "draft" })
      .returning();
    created.push({ ...o, supplier: { id: s.id, name: s.name, email: s.email, phone: s.phone } });
  }
  return Response.json({ orders: created });
}

export async function acceptOrderHandler(req: Request, id: number, { db }: Deps): Promise<Response> {
  if (!(await isAuthorized(req))) return unauthorized();
  const rest = await currentRestaurant(db);
  if (!rest || !Number.isInteger(id)) return bad();
  const [o] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, id), eq(orders.restaurantId, rest.id)))
    .limit(1);
  if (!o) return Response.json({ error: "not_found" }, { status: 404 });
  if (o.status !== "draft") return Response.json({ error: "already_accepted" }, { status: 409 });
  const [other] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.supplierId, o.supplierId), eq(orders.weekStart, o.weekStart), eq(orders.status, "accepted")))
    .limit(1);
  if (other) return Response.json({ error: "already_booked_for_week" }, { status: 409 });
  const flipped = await db
    .update(orders)
    .set({ status: "accepted" })
    .where(and(eq(orders.id, id), eq(orders.status, "draft")))
    .returning({ id: orders.id });
  if (!flipped.length) return Response.json({ error: "already_accepted" }, { status: 409 });
  const deliveredAt = atWeekTime(o.weekStart, 0, 8);
  const lines = o.lines.filter((l) => l.nextKg > 0);
  if (lines.length) {
    await db.insert(deliveries).values(
      lines.map((l) => ({ restaurantId: rest.id, ingredientId: l.ingredientId, kg: l.nextKg, deliveredAt, source: "order" as const })),
    );
  }
  return Response.json({ ok: true, deliveredAt });
}
