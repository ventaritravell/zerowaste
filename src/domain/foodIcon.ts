import { FRUITS, fruitPattern } from "../vision/fruits";

/** A food emoji for a product or dish: by name first, then by category, so a new item never shows blank. */
const BY_NAME: Array<[RegExp, string]> = [
  [/banana|pl[aá]tano/i, "🍌"],
  [/strawberr|fres/i, "🍓"],
  [/blueberr|ar[aá]ndano|berr/i, "🫐"],
  [/mango/i, "🥭"],
  [/pineapple|\bpi[nñ]a\b/i, "🍍"],
  [/grapefruit|pomelo|mandarin|tangerine|clementine|satsuma|orange|naranj/i, "🍊"],
  [/lemon|lime|lim[oó]n/i, "🍋"],
  [/apple|manzana/i, "🍎"],
  [/pear|pera/i, "🍐"],
  [/plantain/i, "🍌"],
  [/peach|melocot|nectarine|apricot|plum/i, "🍑"],
  [/cherr|cereza/i, "🍒"],
  [/grape|uva/i, "🍇"],
  [/kiwi/i, "🥝"],
  [/watermelon|sand[ií]a/i, "🍉"],
  [/melon/i, "🍈"],
  [/coconut|coco/i, "🥥"],
  [/avocado|aguacate/i, "🥑"],
  [/spinach|espinaca|kale|lettuce|greens|leaves/i, "🥬"],
  [/tomato|tomate/i, "🍅"],
  [/carrot|zanahoria/i, "🥕"],
  [/cucumber|pepino/i, "🥒"],
  [/potato|patata/i, "🥔"],
  [/onion|cebolla/i, "🧅"],
  [/garlic|ajo/i, "🧄"],
  [/pepper|pimiento/i, "🫑"],
  [/mushroom|seta|champi/i, "🍄"],
  [/yog(h)?urt|yogur/i, "🥣"],
  [/milk|leche|oat drink|almond drink|bebida/i, "🥛"],
  [/cheese|queso/i, "🧀"],
  [/egg|huevo/i, "🥚"],
  [/butter|mantequilla/i, "🧈"],
  [/croissant|cruas/i, "🥐"],
  [/bread|pan\b|baguette/i, "🍞"],
  [/rice|arroz/i, "🍚"],
  [/pasta|spaghetti|macarr/i, "🍝"],
  [/salad|ensalada/i, "🥗"],
  [/soup|sopa|stew|guiso/i, "🍲"],
  [/pizza/i, "🍕"],
  [/burger|hamburguesa/i, "🍔"],
  [/sandwich|bocadillo/i, "🥪"],
  [/chicken|pollo/i, "🍗"],
  [/fish|pescado|salmon|salm[oó]n/i, "🐟"],
  [/beef|steak|carne|ternera/i, "🥩"],
  [/honey|miel/i, "🍯"],
  [/juice|zumo/i, "🧃"],
  [/coffee|caf[eé]/i, "☕"],
  [/smoothie|batido/i, "🥤"],
];

const BY_CATEGORY: Record<string, string> = {
  fruit: "🍎",
  produce: "🥕",
  greens: "🥬",
  vegetable: "🥕",
  milk: "🥛",
  dairy: "🧀",
  bakery: "🍞",
  meat: "🥩",
  fish: "🐟",
  meal: "🍽️",
  dish: "🍽️",
  drink: "🥤",
};

export function foodIcon(name: string, category?: string | null): string {
  for (const [re, icon] of BY_NAME) if (re.test(name)) return icon;
  if (category && BY_CATEGORY[category.toLowerCase()]) return BY_CATEGORY[category.toLowerCase()];
  // a fruit the AI named that the shop doesn't stock still looks like fruit
  return FRUITS.some((f) => fruitPattern(f).test(name)) ? "🍎" : "🍽️";
}

const PICTURE: Record<string, string> = {
  "🍌": "banana",
  "🍓": "strawberry",
  "🫐": "blueberries",
  "🥭": "mango",
  "🍍": "pineapple",
  "🍊": "tangerine",
  "🍋": "lemon",
  "🍎": "red-apple",
  "🍐": "pear",
  "🍑": "peach",
  "🍒": "cherries",
  "🍇": "grapes",
  "🥝": "kiwi-fruit",
  "🍉": "watermelon",
  "🍈": "watermelon",
  "🥥": "coconut",
  "🥑": "avocado",
  "🥬": "leafy-green",
  "🍅": "tomato",
  "🥕": "carrot",
  "🥒": "cucumber",
  "🥔": "potato",
  "🧅": "onion",
  "🫑": "bell-pepper",
  "🥣": "bowl-with-spoon",
  "🥛": "glass-of-milk",
  "🧀": "cheese-wedge",
  "🥚": "egg",
  "🍞": "bread",
  "🍚": "cooked-rice",
  "🍝": "spaghetti",
  "🥗": "green-salad",
  "🍲": "pot-of-food",
  "🍕": "pizza",
  "🍔": "hamburger",
  "🥪": "sandwich",
  "🍗": "poultry-leg",
  "🐟": "fish",
  "🥩": "cut-of-meat",
  "🍯": "honey-pot",
  "🧃": "beverage-box",
  "🥤": "cup-with-straw",
  "🍽️": "fork-and-knife-with-plate"
};

/** The 3D picture for a product or dish (Microsoft Fluent Emoji, MIT), or null to fall back to the emoji. */
export function foodPicture(name: string, category?: string | null): string | null {
  const slug = PICTURE[foodIcon(name, category)];
  return slug ? `/food/${slug}.png` : null;
}
