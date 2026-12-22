/**
 * The fruits a kitchen bin camera may see, whether or not the shop stocks them. The shop's catalog
 * is only a short list; given that list alone, a fast model forces anything it doesn't know onto the
 * nearest catalog name (a grapefruit came out as "avocado"). This guide gives it every common fruit's
 * name, what tells it apart from its look-alikes, and what one piece weighs.
 *
 * Order matters for matching by name: "grapefruit" comes before "grape", "pineapple" before "apple".
 */
export type Fruit = {
  name: string;
  /** what one typical piece weighs, kg */
  kg: number;
  /** how to tell it from the fruits it gets mistaken for; only where that happens */
  look?: string;
  /** other words for it, matched as well as the name */
  also?: string[];
};

export const FRUITS: Fruit[] = [
  { name: "grapefruit", kg: 0.35, look: "big round citrus, bigger than an orange, pale yellow to pink-blushed smooth dimpled skin; cut, pink-red or pale yellow segments", also: ["pomelo"] },
  { name: "orange", kg: 0.2, look: "round, bright orange dimpled skin; cut, orange juicy segments", also: ["blood orange"] },
  { name: "mandarin", kg: 0.08, look: "small flattened orange citrus with loose easy-peel skin", also: ["tangerine", "clementine", "satsuma"] },
  { name: "lemon", kg: 0.1, look: "yellow oval citrus with a pointed tip at each end" },
  { name: "lime", kg: 0.07, look: "small round green citrus, smooth shiny skin; cut, pale green segments" },
  { name: "avocado", kg: 0.2, look: "pear-shaped and fist-sized, never longer than a palm, dark green to purple-black pebbly bumpy skin; cut, buttery pale green flesh around one big brown pit; never citrus segments" },
  { name: "banana", kg: 0.12 },
  { name: "plantain", kg: 0.3, look: "like a big banana but longer, thicker and angular, often green or black-skinned" },
  { name: "pineapple", kg: 1.2 },
  { name: "apple", kg: 0.18, look: "round with a stem dent on top, smooth shiny red, green or yellow skin; cut, white crisp flesh" },
  { name: "pear", kg: 0.18, look: "narrow neck and wide bottom, green, yellow or brown skin; cut, white grainy flesh" },
  { name: "quince", kg: 0.3, look: "lumpy yellow pear-like fruit, often fuzzy" },
  { name: "peach", kg: 0.15, look: "fuzzy skin, yellow-orange blushed red, a crease down one side" },
  { name: "nectarine", kg: 0.14, look: "like a peach but smooth and shiny" },
  { name: "apricot", kg: 0.04, look: "small orange velvety stone fruit, smaller than a peach" },
  { name: "plum", kg: 0.06, look: "small round purple, red or yellow smooth skin with a dusty bloom" },
  { name: "cherry", kg: 0.008, also: ["cherries"] },
  { name: "mango", kg: 0.3, look: "oval kidney shape, smooth green, yellow and red skin; cut, deep yellow-orange flesh around a flat stone" },
  { name: "papaya", kg: 0.5, look: "long oval, yellow-green skin; cut, orange-salmon flesh with a cavity of black seeds" },
  { name: "kiwi", kg: 0.08, look: "small brown fuzzy egg shape; cut, bright green flesh with a ring of tiny black seeds" },
  { name: "passion fruit", kg: 0.03, look: "small round purple wrinkly shell; cut, yellow pulp full of black seeds" },
  { name: "pomegranate", kg: 0.3, look: "round red leathery skin with a crown on top; cut, packed red jewel-like seeds" },
  { name: "fig", kg: 0.05, look: "small teardrop, purple or green; cut, pink-red flesh full of tiny seeds" },
  { name: "dragon fruit", kg: 0.35, look: "hot-pink skin with green-tipped scales; cut, white or magenta flesh with black seeds", also: ["pitaya"] },
  { name: "lychee", kg: 0.02, look: "small round bumpy red-brown shell; peeled, white translucent flesh" },
  { name: "persimmon", kg: 0.2, look: "shiny orange tomato-like fruit with a flat green leafy cap", also: ["kaki"] },
  { name: "guava", kg: 0.1, look: "round or pear-shaped green skin; cut, pink or white flesh with seeds" },
  { name: "star fruit", kg: 0.1, look: "yellow ribbed fruit that cuts into stars", also: ["carambola"] },
  { name: "coconut", kg: 0.7 },
  { name: "date", kg: 0.01, look: "small brown wrinkly oblong" },
  { name: "watermelon", kg: 3, look: "huge, green striped rind; cut, red flesh with black seeds" },
  { name: "cantaloupe", kg: 1.2, look: "round melon with a beige net-like rind; cut, orange flesh" },
  { name: "honeydew", kg: 1.5, look: "smooth pale green-yellow melon; cut, pale green flesh" },
  { name: "melon", kg: 1.5, look: "big oval melon, yellow or green rind; cut, pale flesh with seeds in the middle" },
  { name: "grapes", kg: 0.005, look: "small round green, red or purple berries, usually on a stem in a bunch", also: ["grape"] },
  { name: "strawberry", kg: 0.015, also: ["strawberries"] },
  { name: "raspberry", kg: 0.004, also: ["raspberries"] },
  { name: "blackberry", kg: 0.005, also: ["blackberries"] },
  { name: "blueberry", kg: 0.002, also: ["blueberries"] },
  { name: "cranberry", kg: 0.001, also: ["cranberries"] },
  { name: "currants", kg: 0.001, also: ["redcurrants", "blackcurrants"] },
  { name: "gooseberry", kg: 0.004, also: ["gooseberries"] },
  { name: "rhubarb", kg: 0.15, look: "long red-pink celery-like stalks" },
  { name: "tomato", kg: 0.12, look: "shiny smooth red with a green star-shaped stem; cut, juicy with seeds in jelly; not an apple" },
];

/** One prompt line: every fruit by name, with how to tell the look-alikes apart. */
export function fruitGuide(): string {
  const told = FRUITS.filter((f) => f.look).map((f) => `${f.name} (${f.look})`);
  const named = FRUITS.filter((f) => !f.look).map((f) => f.name);
  return [
    "Fruits you may see, whether or not the shop stocks them, and how to tell look-alikes apart: ",
    told.join("; "),
    `. Also: ${named.join(", ")}.`,
  ].join("");
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A word-start regex for a fruit's name and other names, e.g. /\b(grapefruit|pomelo)/. */
export function fruitPattern(f: Fruit): RegExp {
  return new RegExp(`\\b(${[f.name, ...(f.also ?? [])].map(escape).join("|")})`, "i");
}
