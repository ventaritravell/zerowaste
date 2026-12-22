/**
 * What one piece typically weighs, in kg. A single overhead photo can't weigh anything, so the model
 * counts pieces and guesses one piece's weight; this table keeps that guess realistic. Dense items
 * (avocados, cartons) get over-guessed and leafy ones (spinach) look bigger than they weigh.
 * Scraps come first so "avocado pit" never reads as a whole avocado.
 */
import { FRUITS, fruitPattern } from "./fruits";

const PIECES: Array<[RegExp, number]> = [
  [/banana (peel|skin)/, 0.04],
  [/orange (peel|rind)/, 0.06],
  [/(lemon|lime) (peel|rind)/, 0.03],
  [/(grapefruit|pomelo) (peel|rind)/, 0.1],
  [/melon (rind|skin)/, 0.3],
  [/apple core/, 0.02],
  [/avocado (pit|stone|skin)/, 0.05],
  [/mango (pit|stone|skin)/, 0.07],
  [/pineapple (top|rind|core)/, 0.5],
  [/coffee grounds/, 0.02],
  // every fruit in the guide, before the older single words below
  ...FRUITS.map((f): [RegExp, number] => [fruitPattern(f), f.kg]),
  [/banana/, 0.12],
  [/strawberr/, 0.015],
  [/blueberr/, 0.002],
  [/raspberr/, 0.004],
  [/mango/, 0.3],
  [/pineapple/, 1.2],
  [/orange/, 0.2],
  [/apple/, 0.18],
  [/avocado/, 0.2],
  [/lemon/, 0.1],
  [/lime/, 0.07],
  [/kiwi/, 0.08],
  [/pear/, 0.18],
  [/peach/, 0.15],
  [/coconut/, 0.7],
  [/(spinach|kale|lettuce|rocket|arugula|mint|basil)/, 0.03],
  [/ginger/, 0.05],
  [/cucumber/, 0.3],
  [/carrot/, 0.08],
  [/tomato/, 0.12],
  [/(milk|juice)/, 1],
  [/yog(h)?urt/, 0.5],
];

/** A piece may weigh this much less or more than the typical one before it looks wrong. */
const LOW = 0.5;
const HIGH = 1.5;

/** One typical piece of this item in kg, or null when we don't know it. */
export function pieceKg(label: string): number | null {
  const l = label.toLowerCase();
  for (const [re, kg] of PIECES) if (re.test(l)) return kg;
  return null;
}

/** The model's one-piece weight, held within 0.5×–1.5× of the typical piece for items we know. */
export function calibrateUnitKg(label: string, unitKg: number): number {
  const typical = pieceKg(label);
  if (typical === null) return unitKg;
  return Math.min(typical * HIGH, Math.max(typical * LOW, unitKg));
}
