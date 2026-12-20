import { fmtPct } from "./format";

export type BadgeInput = {
  rate: number | null;
  baselineRate: number | null;
  target: number;
  kgAvoided: number;
  /** far fewer throws logged than usual for the food delivered (see binStats.loggingGap) */
  loggingGap?: boolean;
};
export type BadgeState = {
  certified: boolean;
  /** the rate would pass, but the bin wasn't logged as usual: no badge until logging catches up */
  onHold: boolean;
  rateLabel: string;
  reductionPct: number | null;
  progress: number;
};

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function badgeState({ rate, baselineRate, target, loggingGap = false }: BadgeInput): BadgeState {
  const passes = rate !== null && rate <= target;
  const certified = passes && !loggingGap;
  let progress = 0;
  if (certified) progress = 1;
  else if (rate !== null && baselineRate !== null && baselineRate > target) {
    progress = clamp01((baselineRate - rate) / (baselineRate - target));
  }
  const reductionPct =
    rate !== null && baselineRate !== null && baselineRate > 0 ? ((baselineRate - rate) / baselineRate) * 100 : null;
  return { certified, onHold: passes && loggingGap, rateLabel: fmtPct(rate), reductionPct, progress };
}
