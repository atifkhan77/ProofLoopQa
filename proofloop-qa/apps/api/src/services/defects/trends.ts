import { DEFECT_SEVERITIES } from '../../validations/defect.validation';
import { AGE_BUCKETS, ageBucketOf, DAY_MS } from './ageing';

const HOUR_MS = 3_600_000;
const WEEK_MS = 7 * DAY_MS;

export interface TrendDefect {
  id: string;
  severity: string;
  status: string;
  createdAt: Date;
  closedAt: Date | null;
}

/** Monday 00:00 UTC of the week that contains `date`. */
export function weekStart(date: Date): Date {
  const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return new Date(midnight - ((date.getUTCDay() + 6) % 7) * DAY_MS);
}

/** First day covered by a window of `weeks` weeks; the last one is the current, unfinished week. */
export const windowStart = (weeks: number, now: Date): Date => new Date(weekStart(now).getTime() - (weeks - 1) * WEEK_MS);

function weeklyCounts(defects: readonly TrendDefect[], start: Date, weeks: number) {
  const rows = Array.from({ length: weeks }, (_, index) => ({
    weekStart: new Date(start.getTime() + index * WEEK_MS).toISOString().slice(0, 10),
    opened: 0,
    closed: 0,
  }));
  const rowOf = (date: Date) => rows[Math.floor((date.getTime() - start.getTime()) / WEEK_MS)];
  for (const defect of defects) {
    const opened = rowOf(defect.createdAt);
    if (opened) opened.opened++;
    const closed = defect.closedAt && rowOf(defect.closedAt);
    if (closed) closed.closed++;
  }
  return rows;
}

function meanHoursToResolve(resolved: readonly TrendDefect[]): number | null {
  if (resolved.length === 0) return null;
  const total = resolved.reduce((sum, defect) => sum + (defect.closedAt!.getTime() - defect.createdAt.getTime()), 0);
  return Math.round((total / resolved.length / HOUR_MS) * 10) / 10;
}

/** `reopens`: IDs of the reopened defects, one entry per reopen event in the window. */
export function buildTrends(defects: readonly TrendDefect[], reopens: readonly string[], weeks: number, now: Date) {
  const start = windowStart(weeks, now);
  const active = defects.filter((defect) => defect.status !== 'CLOSED');
  const resolved = defects.filter((defect) => defect.closedAt !== null && defect.closedAt >= start);
  const known = new Set(defects.map((defect) => defect.id));
  const reopened = reopens.filter((id) => known.has(id)); // deleted defects are in no other figure either

  return {
    from: start.toISOString(),
    weeks,
    weekly: weeklyCounts(defects, start, weeks),
    activeCount: active.length,
    openBySeverity: DEFECT_SEVERITIES.map((severity) => ({
      severity,
      count: active.filter((defect) => defect.severity === severity).length,
    })),
    ageing: AGE_BUCKETS.map(({ key }) => ({
      bucket: key,
      count: active.filter((defect) => ageBucketOf(defect.createdAt, now) === key).length,
    })),
    resolvedCount: resolved.length,
    meanHoursToResolve: meanHoursToResolve(resolved),
    // Closed before closing dates were recorded: they cannot be placed in a week or measured.
    closedWithoutDate: defects.filter((defect) => defect.status === 'CLOSED' && defect.closedAt === null).length,
    reopenCount: reopened.length,
    reopenedDefects: new Set(reopened).size,
  };
}
