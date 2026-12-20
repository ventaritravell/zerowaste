import { isScrap } from "@/vision/match";
import { isCompostable } from "./compost";

/**
 * What the bin log says, week by week (rolling 7-day windows ending now, newest first):
 * avoidable waste vs unavoidable trim, compost diverted, how often the camera was right, and
 * whether the kitchen kept logging. Pure, so the dashboard and the public badge agree.
 */

export type BinLog = {
  at: Date;
  kg: number;
  label: string;
  /** the ingredient's category, or "other" for a throw with no ingredient */
  category: string;
  /** false for scraps (peels, pits) and unknown items */
  hasIngredient: boolean;
  source: "vision" | "manual";
  corrected: boolean;
};
export type BinDelivery = { at: Date; kg: number };

export type BinWeek = {
  end: Date;
  throws: number;
  /** food that could have been used: what the order engine and the waste rate count */
  avoidableKg: number;
  /** peels, pits, cores, tops: thrown even with a perfect order, never cut from one */
  trimKg: number;
  /** fruit, veg and trim a vegetable garden can take (no dairy) */
  compostKg: number;
  deliveredKg: number;
  cameraThrows: number;
  corrections: number;
};

const WEEK = 7 * 86_400_000;

export const isTrim = (l: Pick<BinLog, "label" | "hasIngredient">) => !l.hasIngredient && isScrap(l.label);

export function binWeeks(logs: BinLog[], deliveries: BinDelivery[], now: Date, weeks = 4): BinWeek[] {
  return Array.from({ length: weeks }, (_, i) => {
    const end = now.getTime() - i * WEEK;
    const start = end - WEEK;
    const inside = (d: Date) => d.getTime() > start && d.getTime() <= end;
    const ls = logs.filter((l) => inside(l.at));
    const trim = ls.filter(isTrim);
    const avoidable = ls.filter((l) => !isTrim(l));
    const camera = ls.filter((l) => l.source === "vision");
    return {
      end: new Date(end),
      throws: ls.length,
      avoidableKg: avoidable.reduce((n, l) => n + l.kg, 0),
      trimKg: trim.reduce((n, l) => n + l.kg, 0),
      compostKg: ls.filter((l) => isTrim(l) || isCompostable(l.category)).reduce((n, l) => n + l.kg, 0),
      deliveredKg: deliveries.filter((d) => inside(d.at)).reduce((n, d) => n + d.kg, 0),
      cameraThrows: camera.length,
      corrections: camera.filter((l) => l.corrected).length,
    };
  });
}

/** Every correction is a labelled example; the rest the camera got right first time. */
export function cameraAccuracy(weeks: BinWeek[]) {
  const cameraThrows = weeks.reduce((n, w) => n + w.cameraThrows, 0);
  const corrections = weeks.reduce((n, w) => n + w.corrections, 0);
  return { cameraThrows, corrections, rightFirstTime: cameraThrows ? (cameraThrows - corrections) / cameraThrows : null };
}

/** Below this share of the usual throws per kg delivered, the week looks under-logged. */
export const GAP_RATIO = 0.5;
const MIN_HISTORY_THROWS = 6;

/**
 * A kitchen could look certified by not using the bin camera on busy shifts. Compare this week's
 * throws per kg delivered with the weeks before: far fewer throws for as much food means the bin
 * wasn't being logged, and the badge holds its certification until logging catches up.
 */
export function loggingGap(weeks: BinWeek[]): { flagged: boolean; throws: number; expected: number } {
  const [cur, ...prior] = weeks;
  const hist = prior.filter((w) => w.deliveredKg > 0);
  const histThrows = hist.reduce((n, w) => n + w.throws, 0);
  const histKg = hist.reduce((n, w) => n + w.deliveredKg, 0);
  if (!cur || cur.deliveredKg <= 0 || histThrows < MIN_HISTORY_THROWS || histKg <= 0) {
    return { flagged: false, throws: cur?.throws ?? 0, expected: 0 };
  }
  const expected = (histThrows / histKg) * cur.deliveredKg;
  return { flagged: cur.throws < expected * GAP_RATIO, throws: cur.throws, expected: Math.round(expected) };
}
