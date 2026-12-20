/**
 * Compost from the bin: fruit and veg scraps can go to a vegetable garden's compost heap;
 * milk and dairy can't (they rot, smell and draw pests), so they're left out.
 */

/** Food scraps are mostly water: about 30% of their weight is left as finished compost. */
export const COMPOST_YIELD = 0.3;

const NOT_COMPOST = new Set(["milk", "dairy", "meat", "fish"]);

export const isCompostable = (category: string) => !NOT_COMPOST.has(category.toLowerCase());

export type CompostItem = { name: string; category: string; kg: number };

export type Compost = {
  /** kg of scraps a garden can take */
  scrapsKg: number;
  /** about how much compost those scraps become */
  compostKg: number;
  /** the biggest scraps, largest first */
  top: Array<{ name: string; kg: number }>;
};

export function compostFrom(items: CompostItem[], topN = 3): Compost {
  const scraps = items.filter((i) => i.kg > 0 && isCompostable(i.category));
  const scrapsKg = scraps.reduce((n, i) => n + i.kg, 0);
  return {
    scrapsKg,
    compostKg: scrapsKg * COMPOST_YIELD,
    top: [...scraps]
      .sort((a, b) => b.kg - a.kg)
      .slice(0, topN)
      .map((i) => ({ name: i.name, kg: i.kg })),
  };
}

/** The message a kitchen sends to a garden to offer its scraps. */
export function compostMessage(kitchen: string, city: string, scrapsKg: number): string {
  const kg = scrapsKg < 10 ? scrapsKg.toFixed(1) : Math.round(scrapsKg).toString();
  return `Hi! We're ${kitchen} in ${city}. This week we have about ${kg} kg of fruit and veg scraps for compost, free for your vegetable garden. Could you pick them up, or should we bring them over?`;
}
