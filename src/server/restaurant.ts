import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { ingredients, restaurants } from "@/db/schema";

export const DEFAULT_SLUG = process.env.RESTAURANT_SLUG || "casa-verde";

/** The restaurant this deployment serves (single-tenant demo). */
export async function currentRestaurant(db: Db, slug = DEFAULT_SLUG) {
  const [r] = await db.select().from(restaurants).where(eq(restaurants.slug, slug)).limit(1);
  return r ?? null;
}

export async function restaurantIngredients(db: Db, restaurantId: number) {
  return db.select().from(ingredients).where(eq(ingredients.restaurantId, restaurantId)).orderBy(ingredients.name);
}
