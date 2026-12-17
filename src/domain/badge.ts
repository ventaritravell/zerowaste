import { fmtPct } from "./format";

export type BadgeInput = { rate: number | null; baselineRate: number | null; target: number; kgAvoided: number };
export type BadgeState = {
  certified: boolean;
  rateLabel: string;
  reductionPct: number | null;
  progress: number;
};

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function badgeState({ rate, baselineRate, target }: BadgeInput): BadgeState {
  const certified = rate !== null && rate <= target;
  let progress = 0;
  if (certified) progress = 1;
  else if (rate !== null && baselineRate !== null && baselineRate > target) {
    progress = clamp01((baselineRate - rate) / (baselineRate - target));
  }
  const reductionPct =
    rate !== null && baselineRate !== null && baselineRate > 0 ? ((baselineRate - rate) / baselineRate) * 100 : null;
  return { certified, rateLabel: fmtPct(rate), reductionPct, progress };
}
