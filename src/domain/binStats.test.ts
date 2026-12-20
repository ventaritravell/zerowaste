import { describe, expect, it } from "vitest";
import { binWeeks, cameraAccuracy, loggingGap, type BinLog, type BinDelivery } from "./binStats";

const NOW = new Date("2026-12-21T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);
const log = (d: number, o: Partial<BinLog> = {}): BinLog => ({
  at: daysAgo(d), kg: 0.5, label: "Bananas", category: "fruit", hasIngredient: true, source: "vision", corrected: false, ...o,
});
const del = (d: number, kg = 20): BinDelivery => ({ at: daysAgo(d), kg });

describe("bin weeks", () => {
  it("splits the last 4 weeks into rolling 7-day windows, newest first", () => {
    const w = binWeeks([log(1), log(2), log(9)], [del(3), del(10)], NOW, 4);
    expect(w).toHaveLength(4);
    expect(w[0]).toMatchObject({ throws: 2, deliveredKg: 20 });
    expect(w[1]).toMatchObject({ throws: 1, deliveredKg: 20 });
  });

  it("keeps peels and pits as trim: compost, but not avoidable waste", () => {
    const [w] = binWeeks(
      [log(1, { label: "Banana peel", hasIngredient: false, kg: 0.2 }), log(1, { kg: 1 }), log(1, { label: "Oat milk", category: "milk", kg: 1 })],
      [],
      NOW,
      1,
    );
    expect(w.trimKg).toBeCloseTo(0.2);
    expect(w.avoidableKg).toBeCloseTo(2);
    expect(w.compostKg).toBeCloseTo(1.2); // bananas + peel; the milk stays out
  });
});

describe("camera accuracy", () => {
  it("counts corrections as the labelled dataset and the rest as right first time", () => {
    const w = binWeeks([log(1), log(1), log(1, { corrected: true }), log(1, { source: "manual" })], [], NOW, 1);
    expect(cameraAccuracy(w)).toEqual({ cameraThrows: 3, corrections: 1, rightFirstTime: 2 / 3 });
  });
});

describe("logging gap", () => {
  const usual = [log(8), log(9), log(10), log(11), log(15), log(16), log(17), log(18), log(22), log(23), log(24), log(25)];
  const usualDel = [del(10), del(17), del(24)];

  it("flags a week with far fewer throws than usual for the food delivered", () => {
    const w = binWeeks([log(1), ...usual], [del(3), ...usualDel], NOW, 4);
    expect(loggingGap(w)).toMatchObject({ flagged: true });
  });

  it("is quiet when logging keeps up with deliveries", () => {
    const w = binWeeks([log(1), log(2), log(3), log(4), ...usual], [del(3), ...usualDel], NOW, 4);
    expect(loggingGap(w).flagged).toBe(false);
  });

  it("is quiet when deliveries also dropped (a quiet week, not a skipped camera)", () => {
    const w = binWeeks([log(1), ...usual], [del(3, 5), ...usualDel], NOW, 4);
    expect(loggingGap(w).flagged).toBe(false);
  });

  it("needs some history before judging", () => {
    expect(loggingGap(binWeeks([], [del(3)], NOW, 4)).flagged).toBe(false);
  });
});

describe("badge under a logging gap", () => {
  it("puts certification on hold, even when the rate looks good", async () => {
    const { badgeState } = await import("./badge");
    const ok = badgeState({ rate: 0.05, baselineRate: 0.2, target: 0.1, kgAvoided: 0 });
    expect(ok).toMatchObject({ certified: true, onHold: false });
    const held = badgeState({ rate: 0.05, baselineRate: 0.2, target: 0.1, kgAvoided: 0, loggingGap: true });
    expect(held).toMatchObject({ certified: false, onHold: true });
  });
});
