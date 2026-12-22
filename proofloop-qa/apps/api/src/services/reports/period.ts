/** Calendar days of a report in the reader's time zone, and the instants at which they begin. */

const DAY_MS = 86_400_000;
export const DEFAULT_DAYS = 30;
export const MAX_DAYS = 366;

export interface ReportPeriod {
  /** First and last day, both inclusive (YYYY-MM-DD). */
  from: string;
  to: string;
  timeZone: string;
  days: number;
  /** The period of the same number of days that ends the day before `from`. */
  previousFrom: string;
  previousTo: string;
}

const utc = (day: string) => Date.parse(`${day}T00:00:00Z`);
const toDay = (time: number) => new Date(time).toISOString().slice(0, 10);

export const addDays = (day: string, count: number): string => toDay(utc(day) + count * DAY_MS);
export const daysBetween = (from: string, to: string): number => Math.round((utc(to) - utc(from)) / DAY_MS) + 1;

/** False for text that only looks like a date, such as 2026-02-30. */
export function isCalendarDay(text: string): boolean {
  const time = utc(text);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(time) && toDay(time) === text;
}

/** Named zones only: Intl also accepts offsets such as "+05:00", which have no daylight saving rules. */
export function isTimeZone(name: string): boolean {
  if (!/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/.test(name)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name });
    return true;
  } catch {
    return false; // RangeError: unknown zone
  }
}

/** Returns the wall clock of a zone at an instant, as if that clock showed UTC. */
function wallClock(timeZone: string): (time: number) => number {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  });
  return (time) => {
    const parts = Object.fromEntries(format.formatToParts(time).map(({ type, value }) => [type, Number(value)]));
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  };
}

export const today = (timeZone: string, now: Date): string => toDay(wallClock(timeZone)(now.getTime()));

/**
 * First instant of a local day. The offsets of the day before and after are both tried, because
 * a clock change can fall on midnight: the day then starts at 01:00, or midnight happens twice.
 */
function startOfDay(day: string, clock: (time: number) => number): number {
  const midnight = utc(day);
  const candidates = [midnight - DAY_MS, midnight + DAY_MS]
    .map((near) => midnight - (clock(near) - near))
    .sort((a, b) => a - b);
  return candidates.find((time) => toDay(clock(time)) === day) ?? candidates[1];
}

/** Start of each of `count` days from `from`, plus the end of the last one: count + 1 instants. */
export function dayBoundaries(from: string, count: number, timeZone: string): Date[] {
  const clock = wallClock(timeZone);
  return Array.from({ length: count + 1 }, (_, index) => new Date(startOfDay(addDays(from, index), clock)));
}

export type PeriodResult = { period: ReportPeriod } | { field: 'from' | 'to'; message: string };

/** A missing `to` is today; a missing `from` gives 30 days up to `to`. */
export function resolvePeriod(input: { from?: string; to?: string; timeZone: string }, now: Date): PeriodResult {
  const to = input.to ?? today(input.timeZone, now);
  const from = input.from ?? addDays(to, 1 - DEFAULT_DAYS);
  if (from > to) return { field: 'from', message: 'The start date must not be after the end date' };
  const days = daysBetween(from, to);
  if (days > MAX_DAYS) return { field: 'to', message: `The range must not be longer than ${MAX_DAYS} days` };
  return {
    period: { from, to, timeZone: input.timeZone, days, previousFrom: addDays(from, -days), previousTo: addDays(from, -1) },
  };
}
