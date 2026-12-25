/** What a child can do with a food in "Rescue the Food". */
export type GameAction = "eat" | "cook" | "freeze" | "compost";

export type KidsFood = {
  id: string;
  name: string;
  /** what saves it once it's getting old */
  rescue: ("cook" | "freeze")[];
  fact: string;
  /** where the fact's number comes from; null when the fact has no number */
  source: { name: string; url: string } | null;
  tip: string;
};

const WRAP_2024 = {
  name: "WRAP, 2024",
  url: "https://www.wrap.ngo/media-centre/press-releases/loose-fruit-and-vegetables-cut-household-food-waste",
};
const WRAP_MILK = {
  name: "WRAP, 2018",
  url: "https://www.wrap.ngo/content/opportunities-reduce-waste-along-journey-milk-dairy-home",
};

/**
 * The game's foods. Every number was read on the linked page (Dec 2026); foods with no checked
 * number get a fact without one.
 */
export const KIDS_FOODS: KidsFood[] = [
  {
    id: "pear", name: "Pear", rescue: ["cook", "freeze"],
    fact: "Soft pears are still good inside: they're just riper and sweeter.",
    source: null,
    tip: "Bake soft pears into a crumble, or slice and freeze them for smoothies.",
  },
  {
    id: "carrot", name: "Carrot", rescue: ["cook"],
    fact: "Every day, homes in the UK throw away about 2.1 million whole carrots.",
    source: WRAP_2024,
    tip: "Bendy carrots are fine: grate them into a sauce or roast them.",
  },
  {
    id: "croissant", name: "Croissant", rescue: ["freeze", "cook"],
    fact: "Croissants go stale in a day or two, but stale doesn't mean bad.",
    source: null,
    tip: "Freeze croissants you won't eat today, then warm them in the oven.",
  },
  {
    id: "bread", name: "Bread", rescue: ["freeze", "cook"],
    fact: "Bread that's a bit dry isn't bad: it's perfect for toast, croutons or breadcrumbs.",
    source: null,
    tip: "Keep bread in the freezer and toast slices straight from frozen.",
  },
  {
    id: "banana", name: "Banana", rescue: ["freeze", "cook"],
    fact: "Every day, homes in the UK throw away about 1 million whole bananas.",
    source: WRAP_2024,
    tip: "Brown bananas make the best banana bread, or freeze them for smoothies.",
  },
  {
    id: "apple", name: "Apple", rescue: ["cook"],
    fact: "Every day, homes in the UK throw away about 33,000 whole apples.",
    source: WRAP_2024,
    tip: "Keep apples in the fridge: they stay crunchy for weeks. Soft ones make apple sauce.",
  },
  {
    id: "milk", name: "Milk", rescue: ["cook", "freeze"],
    fact: "UK homes pour away about 490 million pints of milk a year.",
    source: WRAP_MILK,
    tip: "Keep the fridge below 5°C so milk lasts longer, and use extra in pancakes.",
  },
  {
    id: "rice", name: "Rice", rescue: ["freeze"],
    fact: "Cooked rice is easy to make too much of, and leftovers often end up in the bin.",
    source: null,
    tip: "Cool leftover rice quickly and freeze it, then use it for fried rice.",
  },
  {
    id: "potato", name: "Potato", rescue: ["cook"],
    fact: "Every day, homes in the UK throw away about 2.9 million whole potatoes.",
    source: WRAP_2024,
    tip: "Store potatoes somewhere cool and dark so they don't sprout.",
  },
  {
    id: "tomato", name: "Tomato", rescue: ["cook"],
    fact: "Every day, homes in the UK throw away about 1.4 million whole tomatoes.",
    source: WRAP_2024,
    tip: "Wrinkly tomatoes are perfect for pasta sauce or soup.",
  },
  {
    id: "lettuce", name: "Lettuce", rescue: ["cook"],
    fact: "Every day, homes in the UK throw away about 170,000 whole lettuces.",
    source: WRAP_2024,
    tip: "Buy only the salad you'll eat this week, and keep it in the fridge drawer.",
  },
  {
    id: "cheese", name: "Cheese", rescue: ["freeze", "cook"],
    fact: "Hard cheese keeps for weeks when it's wrapped well.",
    source: null,
    tip: "Grate the last bits of cheese and freeze them for pizza or pasta.",
  },
];
