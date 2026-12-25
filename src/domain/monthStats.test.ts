import { describe, expect, it } from "vitest";
import { monthStart, shiftMonth } from "./week";
import { monthHeadline, monthTotals, type MonthTotal } from "./monthStats";

const NOW = new Date("2026-12-25T10:00:00+01:00");
const m = (iso: string) => new Date(iso);

describe("month helpers", () => {
  it("finds the 1st of the month in Madrid", () => {
    expect(monthStart(NOW)).toEqual(m("2026-12-01T00:00:00+01:00"));
    expect(shiftMonth(NOW, -1)).toEqual(m("2026-11-01T00:00:00+01:00"));
  });
  it("crosses the summer-time change", () => {
    expect(shiftMonth(m("2026-04-15T12:00:00+02:00"), -1)).toEqual(m("2026-03-01T00:00:00+01:00"));
    expect(monthStart(m("2026-04-01T00:30:00+02:00"))).toEqual(m("2026-04-01T00:00:00+02:00"));
  });
});

describe("monthTotals", () => {
  it("gives empty months when nothing was logged", () => {
    const t = monthTotals([], NOW, 4);
    expect(t).toHaveLength(4);
    expect(t.every((x) => x.kg === 0)).toBe(true);
    expect(t.map((x) => x.isCurrent)).toEqual([false, false, false, true]);
    expect(t[0].monthStart).toEqual(m("2026-09-01T00:00:00+02:00"));
  });
  it("adds up each month without trim", () => {
    const t = monthTotals(
      [
        { at: m("2026-11-10T12:00:00+01:00"), kg: 2, label: "Bread" },
        { at: m("2026-11-11T12:00:00+01:00"), kg: 5, label: "Banana peel" },
        { at: m("2026-12-02T12:00:00+01:00"), kg: 1.25, label: "Pear" },
        { at: m("2026-05-02T12:00:00+02:00"), kg: 9, label: "Pear" },
      ],
      NOW,
      2,
    );
    expect(t.map((x) => x.kg)).toEqual([2, 1.3]);
  });
});

const totals = (kgs: number[]): MonthTotal[] =>
  kgs.map((kg, i) => ({ monthStart: shiftMonth(NOW, i - (kgs.length - 1)), kg, isCurrent: i === kgs.length - 1 }));

describe("monthHeadline", () => {
  it("compares the last two full months, not the one going on", () => {
    expect(monthHeadline(totals([40, 30, 19, 5]))).toEqual({
      kind: "cut",
      kg: 11,
      month: m("2026-11-01T00:00:00+01:00"),
      prev: m("2026-10-01T00:00:00+02:00"),
    });
  });
  it("says when waste went up", () => {
    expect(monthHeadline(totals([0, 20, 26, 3]))).toMatchObject({ kind: "more", kg: 6 });
  });
  it("calls tiny changes the same", () => {
    expect(monthHeadline(totals([0, 20, 20.3, 3]))).toMatchObject({ kind: "same" });
  });
  it("has nothing to say without two full months of logs", () => {
    expect(monthHeadline(totals([0, 0, 0, 0]))).toEqual({ kind: "none" });
    expect(monthHeadline(totals([0, 0, 12, 3]))).toEqual({ kind: "none" });
  });
});
