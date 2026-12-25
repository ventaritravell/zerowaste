import { describe, expect, it } from "vitest";
import { monthStart, shiftMonth } from "./week";
import { monthHeadline, monthTotals, type MonthTotal } from "./monthStats";

const NOW = new Date("2026-12-25T10:00:00+01:00");
const m = (iso: string) => new Date(iso);
const EARLY = new Date("2026-01-01T00:00:00+01:00");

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
    expect(monthHeadline(totals([40, 30, 19, 5]), EARLY)).toEqual({
      kind: "cut",
      kg: 11,
      month: m("2026-11-01T00:00:00+01:00"),
      prev: m("2026-10-01T00:00:00+02:00"),
    });
  });
  it("says when waste went up", () => {
    expect(monthHeadline(totals([0, 20, 26, 3]), EARLY)).toMatchObject({ kind: "more", kg: 6 });
  });
  it("calls tiny changes the same", () => {
    expect(monthHeadline(totals([0, 20, 20.3, 3]), EARLY)).toMatchObject({ kind: "same" });
  });
  it("has nothing to say when nothing was ever logged", () => {
    expect(monthHeadline(totals([0, 0, 0, 0]), null)).toEqual({ kind: "none" });
  });
  it("says counting has started when there are logs but not two full months", () => {
    // camera on since 3 December: only the month going on has logs
    expect(monthHeadline(totals([0, 0, 0, 14]), m("2026-12-03T12:00:00+01:00"))).toEqual({
      kind: "starting",
      since: m("2026-12-01T00:00:00+01:00"),
    });
    expect(monthHeadline(totals([0, 0, 12, 3]), m("2026-11-02T12:00:00+01:00"))).toMatchObject({ kind: "starting" });
  });
  it("never compares against the half month the camera started in", () => {
    // started 20 October: October is only 11 days, so it can't be compared with a full November
    expect(monthHeadline(totals([0, 5, 20, 9]), m("2026-10-20T12:00:00+02:00"))).toMatchObject({ kind: "starting" });
    // started 20 September: October and November are both full months
    expect(monthHeadline(totals([5, 30, 20, 9]), m("2026-09-20T12:00:00+02:00"))).toMatchObject({ kind: "cut", kg: 10 });
  });
});
