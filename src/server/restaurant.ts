import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { ingredients, restaurants } from "@/db/schema";

export const DEFAULT_SLUG = process.env.RESTAURANT_SLUG || "verde-smoothies";

/** The restaurant this deployment serves (single-tenant demo). */
export async function currentRestaurant(db: Db, slug = DEFAULT_SLUG) {
  const [r] = await db.select().from(restaurants).where(eq(restaurants.slug, slug)).limit(1);
  if (r) return r;
  // a deployment still pointing at the old demo slug opens the only restaurant there is
  const [first] = await db.select().from(restaurants).orderBy(restaurants.id).limit(1);
  return first ?? null;
}

export async function restaurantIngredients(db: Db, restaurantId: number) {
  return db.select().from(ingredients).where(eq(ingredients.restaurantId, restaurantId)).orderBy(ingredients.name);
}
