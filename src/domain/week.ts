const TZ = "Europe/Madrid";
const DAY = 86_400_000;
export const WEEK_MS = 7 * DAY;

const offsetFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "longOffset" });

/** Minutes Madrid is ahead of UTC at instant `d` (60 in winter, 120 in summer). */
export function madridOffsetMinutes(d: Date): number {
  const part = offsetFmt.formatToParts(d).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(part);
  if (!m) return 0;
  const sign = m[1] === "-" ? -1 : 1;
  return sign * (Number(m[2]) * 60 + Number(m[3] ?? 0));
}

/** Converts a Madrid wall-clock time (expressed as a UTC-based Date) to the real instant. */
function fromMadridWallClock(wall: Date): Date {
  let guess = new Date(wall.getTime() - madridOffsetMinutes(wall) * 60_000);
  guess = new Date(wall.getTime() - madridOffsetMinutes(guess) * 60_000);
  return guess;
}

/** Monday 00:00 Europe/Madrid of the week containing `d`. */
export function weekStart(d: Date): Date {
  const wall = new Date(d.getTime() + madridOffsetMinutes(d) * 60_000);
  const dow = (wall.getUTCDay() + 6) % 7; // Monday = 0
  const mondayWall = Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate() - dow);
  return fromMadridWallClock(new Date(mondayWall));
}

export function weekRange(d: Date): { start: Date; end: Date } {
  const start = weekStart(d);
  // next Monday: jump 7.5 days then snap, so DST weeks (167h/169h) stay correct
  const end = weekStart(new Date(start.getTime() + WEEK_MS + DAY / 2));
  return { start, end };
}

/** Week start `offset` weeks away from the week containing `d`. */
export function shiftWeek(d: Date, offset: number): Date {
  return weekStart(new Date(weekStart(d).getTime() + offset * WEEK_MS + DAY / 2));
}

/** A Madrid wall-clock moment `days` days and `hours` hours after the week start. */
export function atWeekTime(start: Date, days: number, hours: number): Date {
  const wall = new Date(start.getTime() + madridOffsetMinutes(start) * 60_000);
  const target = Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate() + days, hours);
  return fromMadridWallClock(new Date(target));
}

/** 00:00 Europe/Madrid of the day containing `d`. */
export function dayStart(d: Date): Date {
  const wall = new Date(d.getTime() + madridOffsetMinutes(d) * 60_000);
  return fromMadridWallClock(new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate())));
}

/** The 1st of the month, 00:00 Europe/Madrid, of the month containing `d`. */
export function monthStart(d: Date): Date {
  const wall = new Date(d.getTime() + madridOffsetMinutes(d) * 60_000);
  return fromMadridWallClock(new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), 1)));
}

/** Month start `offset` months away from the month containing `d`. */
export function shiftMonth(d: Date, offset: number): Date {
  const wall = new Date(d.getTime() + madridOffsetMinutes(d) * 60_000);
  return fromMadridWallClock(new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth() + offset, 1)));
}
