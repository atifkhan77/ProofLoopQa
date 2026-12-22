/** Calendar days as YYYY-MM-DD text. They are compared and shifted without any local time zone. */

const DAY_MS = 86_400_000;
const utc = (day: string) => Date.parse(`${day}T00:00:00Z`);

export const PRESET_DAYS = [7, 30, 90, 365] as const;
export const DEFAULT_DAYS = 30;

export const addDays = (day: string, count: number): string => new Date(utc(day) + count * DAY_MS).toISOString().slice(0, 10);

export const browserTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** The current day in a zone; a zone from the URL can be unknown, then the browser's own is used. */
export function todayIn(timeZone: string, now = new Date()): string {
  const format = (zone: string) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  try {
    return format(timeZone);
  } catch {
    return format(browserTimeZone());
  }
}

/** The API's defaults: up to today, 30 days long. */
export function effectiveRange(range: { from?: string; to?: string }, today: string): { from: string; to: string } {
  const to = range.to ?? today;
  if (range.from) return { from: range.from, to };
  return { from: Number.isNaN(utc(to)) ? '' : addDays(to, 1 - DEFAULT_DAYS), to };
}

export const presetRange = (days: number, today: string) => ({ from: addDays(today, 1 - days), to: today });

/** Preset that equals the range, or null for a custom range. */
export function matchingPreset({ from, to }: { from: string; to: string }, today: string): number | null {
  return PRESET_DAYS.find((days) => to === today && from === presetRange(days, today).from) ?? null;
}

export function timeZoneOptions(selected: string): string[] {
  const list = (Intl as typeof Intl & { supportedValuesOf?: (key: 'timeZone') => string[] }).supportedValuesOf?.('timeZone') ?? [];
  return [...new Set(['UTC', selected, ...list])].sort();
}

const DAY = { day: 'numeric', month: 'short', timeZone: 'UTC' } as const;
export const formatDay = (day: string) => new Date(utc(day)).toLocaleDateString(undefined, { ...DAY, year: 'numeric' });
export const formatShortDay = (day: string) => new Date(utc(day)).toLocaleDateString(undefined, DAY);
export const formatRange = (from: string, to: string) => (from === to ? formatDay(from) : `${formatDay(from)} – ${formatDay(to)}`);
export const formatInstant = (iso: string, timeZone: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone });
