/**
 * The fruits a kitchen bin camera may see, whether or not the shop stocks them. The shop's catalog
 * is only a short list; given that list alone, a fast model forces anything it doesn't know onto the
 * nearest catalog name (a grapefruit came out as "avocado"). This guide gives it every common fruit's
 * name, what tells it apart from its look-alikes, how it looks very ripe and gone bad, and what one
 * piece weighs.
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
  /** very ripe: still fine to eat or use, not spoiled */
  ripe?: string;
  /** gone bad: what the camera should log as spoiled */
  bad?: string;
};

export const FRUITS: Fruit[] = [
  { name: "grapefruit", kg: 0.35, look: "big round citrus, bigger than an orange, pale yellow to pink-blushed smooth dimpled skin; cut, pink-red or pale yellow segments", also: ["pomelo"], ripe: "heavy, skin a bit soft and duller", bad: "soft sunken patches, white or blue-green powdery mould, wet split skin" },
  { name: "orange", kg: 0.2, look: "round, bright orange dimpled skin; cut, orange juicy segments", also: ["blood orange"], ripe: "deep orange, skin slightly loose", bad: "soft sunken spots, white then blue-green powdery mould, shrivelled hard skin" },
  { name: "mandarin", kg: 0.08, look: "small flattened orange citrus with loose easy-peel skin", also: ["tangerine", "clementine", "satsuma"], ripe: "skin puffy and loose", bad: "blue-green mould, collapsed soft wet fruit" },
  { name: "lemon", kg: 0.1, look: "yellow oval citrus with a pointed tip at each end", ripe: "deep yellow, slightly soft", bad: "blue-green or white mould, hard brown shrivelled skin" },
  { name: "lime", kg: 0.07, look: "small round green citrus, smooth shiny skin; cut, pale green segments", ripe: "turning yellowish", bad: "yellow-brown hard shrivelled skin, brown sunken patches, mould" },
  { name: "avocado", kg: 0.2, look: "pear-shaped and fist-sized, never longer than a palm, dark green to purple-black pebbly bumpy skin; cut, buttery pale green flesh around one big brown pit; never citrus segments", ripe: "skin near black, gives when pressed", bad: "caved-in or very squashy, mould at the stem; cut, brown-black stringy flesh" },
  { name: "banana", kg: 0.12, ripe: "yellow with many brown freckles", bad: "skin mostly or fully black, split and leaking, fruit flies, mould at the stem" },
  { name: "plantain", kg: 0.3, look: "like a big banana but longer, thicker and angular, often green or black-skinned", ripe: "skin mostly black, still firm", bad: "soft wet black skin, mould, leaking" },
  { name: "pineapple", kg: 1.2, ripe: "golden-orange skin, sweet smell, leaves pull out easily", bad: "dark soft wet base, mould between the scales, fermented brown flesh" },
  { name: "apple", kg: 0.18, look: "round with a stem dent on top, smooth shiny red, green or yellow skin; cut, white crisp flesh", ripe: "deeper colour, slight wrinkles at the stem", bad: "wrinkled shrunken skin, big soft brown rotten patches, mould rings" },
  { name: "pear", kg: 0.18, look: "narrow neck and wide bottom, green, yellow or brown skin; cut, white grainy flesh", ripe: "yellow, gives at the neck", bad: "brown soft collapsing, wet patches, mould" },
  { name: "quince", kg: 0.3, look: "lumpy yellow pear-like fruit, often fuzzy", ripe: "deep yellow, strong scent", bad: "brown soft patches, mould" },
  { name: "peach", kg: 0.15, look: "fuzzy skin, yellow-orange blushed red, a crease down one side", ripe: "deep colour, very soft, a little wrinkled", bad: "brown sunken rot with fuzzy grey-white mould, leaking juice" },
  { name: "nectarine", kg: 0.14, look: "like a peach but smooth and shiny", ripe: "deep red, soft", bad: "brown sunken rot, fuzzy mould, leaking" },
  { name: "apricot", kg: 0.04, look: "small orange velvety stone fruit, smaller than a peach", ripe: "deep orange, very soft", bad: "wrinkled, brown, fuzzy mould" },
  { name: "plum", kg: 0.06, look: "small round purple, red or yellow smooth skin with a dusty bloom", ripe: "very soft, skin starting to wrinkle", bad: "split and leaking, shrivelled, white or grey fuzzy mould" },
  { name: "cherry", kg: 0.008, also: ["cherries"], ripe: "very dark red, soft", bad: "shrivelled, split, mouldy, brown" },
  { name: "mango", kg: 0.3, look: "oval kidney shape, smooth green, yellow and red skin; cut, deep yellow-orange flesh around a flat stone", ripe: "mostly red-yellow, soft, a few black freckles", bad: "large black sunken patches, wrinkled skin, leaking, fermented smell" },
  { name: "papaya", kg: 0.5, look: "long oval, yellow-green skin; cut, orange-salmon flesh with a cavity of black seeds", ripe: "mostly yellow skin, soft", bad: "sunken black wet spots, mould" },
  { name: "kiwi", kg: 0.08, look: "small brown fuzzy egg shape; cut, bright green flesh with a ring of tiny black seeds", ripe: "very soft when squeezed", bad: "wrinkled, leaking, mould; cut, translucent mushy flesh" },
  { name: "passion fruit", kg: 0.03, look: "small round purple wrinkly shell; cut, yellow pulp full of black seeds", ripe: "deep purple, very wrinkled (that's ripe, still fine)", bad: "mouldy shell, dry and light or leaking" },
  { name: "pomegranate", kg: 0.3, look: "round red leathery skin with a crown on top; cut, packed red jewel-like seeds", ripe: "skin leathery and a little dry", bad: "soft brown patches, mould, brown seeds inside" },
  { name: "fig", kg: 0.05, look: "small teardrop, purple or green; cut, pink-red flesh full of tiny seeds", ripe: "very soft, skin splitting slightly", bad: "leaking, sour, white or grey mould" },
  { name: "dragon fruit", kg: 0.35, look: "hot-pink skin with green-tipped scales; cut, white or magenta flesh with black seeds", also: ["pitaya"], ripe: "scale tips drying and browning", bad: "dark soft patches, mould, mushy flesh" },
  { name: "lychee", kg: 0.02, look: "small round bumpy red-brown shell; peeled, white translucent flesh", ripe: "shell turning brown", bad: "dark brown shell, sour leaking flesh" },
  { name: "persimmon", kg: 0.2, look: "shiny orange tomato-like fruit with a flat green leafy cap", also: ["kaki"], ripe: "very soft, deep orange, jelly-like", bad: "black patches, mould, collapsing" },
  { name: "guava", kg: 0.1, look: "round or pear-shaped green skin; cut, pink or white flesh with seeds", ripe: "yellow, soft", bad: "dark sunken spots, mould" },
  { name: "star fruit", kg: 0.1, look: "yellow ribbed fruit that cuts into stars", also: ["carambola"], ripe: "yellow with browning ridge edges", bad: "mostly brown, soft, mould" },
  { name: "coconut", kg: 0.7, ripe: "husk brown and dry", bad: "cracked and leaking, mould, sour smell" },
  { name: "date", kg: 0.01, look: "small brown wrinkly oblong", ripe: "very soft and sticky", bad: "sugar crust with fuzzy mould" },
  { name: "watermelon", kg: 3, look: "huge, green striped rind; cut, red flesh with black seeds", ripe: "yellow spot underneath, hollow sound", bad: "mushy dark flesh, slimy rind, mould on the cut side" },
  { name: "cantaloupe", kg: 1.2, look: "round melon with a beige net-like rind; cut, orange flesh", ripe: "strong smell, soft at the stem end", bad: "soft wet patches, mould on the rind" },
  { name: "honeydew", kg: 1.5, look: "smooth pale green-yellow melon; cut, pale green flesh", ripe: "creamy-yellow, slightly sticky", bad: "wet soft spots, mould" },
  { name: "melon", kg: 1.5, look: "big oval melon, yellow or green rind; cut, pale flesh with seeds in the middle", ripe: "strong smell, soft at the ends", bad: "wet soft patches, mould on the rind or cut side" },
  { name: "grapes", kg: 0.005, look: "small round green, red or purple berries, usually on a stem in a bunch", also: ["grape"], ripe: "soft, a few starting to wrinkle", bad: "shrivelled raisin-like, split and leaking, grey fuzzy mould on the bunch" },
  { name: "strawberry", kg: 0.015, also: ["strawberries"], ripe: "dark red, soft", bad: "mushy, leaking, grey fuzzy mould" },
  { name: "raspberry", kg: 0.004, also: ["raspberries"], ripe: "dark, soft, falling apart", bad: "white or grey fuzzy mould, leaking" },
  { name: "blackberry", kg: 0.005, also: ["blackberries"], ripe: "very dark, soft", bad: "fuzzy mould, leaking juice" },
  { name: "blueberry", kg: 0.002, also: ["blueberries"], ripe: "soft, slightly wrinkled", bad: "shrivelled or mushy, fuzzy white mould" },
  { name: "cranberry", kg: 0.001, also: ["cranberries"], ripe: "deep red, soft", bad: "shrivelled or mushy, brown" },
  { name: "currants", kg: 0.001, also: ["redcurrants", "blackcurrants"], ripe: "soft, dull", bad: "shrivelled, mouldy" },
  { name: "gooseberry", kg: 0.004, also: ["gooseberries"], ripe: "soft, turning amber", bad: "shrivelled, split, mouldy" },
  { name: "rhubarb", kg: 0.15, look: "long red-pink celery-like stalks", ripe: "stalks limp", bad: "slimy, brown, mushy" },
  { name: "tomato", kg: 0.12, look: "shiny smooth red with a green star-shaped stem; cut, juicy with seeds in jelly; not an apple", ripe: "deep red, soft, skin slightly wrinkled", bad: "split and leaking, sunken black patches, grey-white fuzzy mould" },
];

/** One prompt line: every fruit by name, with how to tell the look-alikes apart. */
export function fruitGuide(): string {
  const told = FRUITS.filter((f) => f.look).map((f) => `${f.name} (${f.look})`);
  const named = FRUITS.filter((f) => !f.look).map((f) => f.name);
  return [
    "Look-alikes to tell apart (examples only: name any food, listed here or not): ",
    told.join("; "),
    `. Also: ${named.join(", ")}.`,
  ].join("");
}

/** One prompt line: how each fruit ages, so the name holds and only gone-bad counts as spoiled. */
export function fruitAges(): string {
  return [
    "How each fruit ages. It keeps the same name at every stage (a black banana is still a banana). Very ripe is not spoiled; gone bad is spoiled. ",
    FRUITS.filter((f) => f.ripe && f.bad).map((f) => `${f.name}: very ripe ${f.ripe}; gone bad ${f.bad}`).join(". "),
    ".",
  ].join("");
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A word-start regex for a fruit's name and other names, e.g. /\b(grapefruit|pomelo)/. */
export function fruitPattern(f: Fruit): RegExp {
  return new RegExp(`\\b(${[f.name, ...(f.also ?? [])].map(escape).join("|")})`, "i");
}
