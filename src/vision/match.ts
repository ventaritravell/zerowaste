type Candidate = { id: number; name: string; aliases: string[] };

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const singular = (w: string) => {
  if (w.endsWith("oes")) return w.slice(0, -2); // tomatoes → tomato, potatoes → potato
  if (w.endsWith("es") && w.length > 4 && !w.endsWith("ses")) return w.slice(0, -1); // tomates → tomate
  if (w.endsWith("s") && w.length > 3) return w.slice(0, -1);
  return w;
};

const key = (s: string) => normalize(s).split(" ").map(singular).join(" ");

/**
 * Matches a model label to a catalog ingredient by name/alias (case, accent and plural-insensitive).
 * strict: whole names only, no single-word overlap, so "oat milk" is not Milk (used for imported orders,
 * where the model was already asked to use the catalog name when it really is that product).
 */
export function matchIngredient(label: string, ingredients: Candidate[], { strict = false } = {}): { id: number } | null {
  const l = key(label);
  if (!l) return null;
  const entries = ingredients.flatMap((i) => [i.name, ...i.aliases].map((n) => ({ id: i.id, k: key(n) })));

  const exact = entries.find((e) => e.k === l);
  if (exact) return { id: exact.id };

  // multi-word alias contained in label ("cooked rice" in "some cooked rice"), then single-token overlap
  const contained = entries.find((e) => e.k.includes(" ") && ` ${l} `.includes(` ${e.k} `));
  if (contained) return { id: contained.id };

  if (strict) return null;
  const tokens = new Set(l.split(" "));
  const token = entries.find((e) => !e.k.includes(" ") && tokens.has(e.k));
  return token ? { id: token.id } : null;
}

const SCRAP = /\b(peels?|rinds?|cores?|pits?|stones?|husks?|skins?|stems?|stalks?|tops?)$/i;

/** Peels, rinds, cores, pits: what's left after prep. Never the ingredient itself, and never money lost. */
export const isScrap = (label: string) => SCRAP.test(label.trim());
