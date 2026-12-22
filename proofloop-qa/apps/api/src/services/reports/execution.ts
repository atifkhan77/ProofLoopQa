import { percent } from '../../utils/percent';
import { sum } from './numbers';
import { addDays } from './period';

export const SOURCES = ['manual', 'automation', 'apiCollection', 'apiAdhoc'] as const;
export type Source = (typeof SOURCES)[number];

/** Results of one source and day, as counted by the database. `day` is a 0-based index. */
export interface ExecutionRow {
  day: number;
  source: Source;
  passed: number;
  failed: number;
  blocked: number;
  skipped: number;
  /** Automation only: the runs that produced the results. */
  passedRuns: number;
  failedRuns: number;
}

export interface SourceTotals {
  passed: number;
  failed: number;
  blocked: number;
  skipped: number;
  total: number;
  passRate: number | null;
  runs: { passed: number; failed: number } | null;
}

/** null: the source cannot be split by the active filter. */
export type TotalsBySource = Record<Source, SourceTotals | null>;

export type Granularity = 'day' | 'week';
const MAX_DAILY_BUCKETS = 92;

function totalsOf(source: Source, rows: readonly ExecutionRow[]): SourceTotals {
  const add = (key: Exclude<keyof ExecutionRow, 'day' | 'source'>) => sum(rows.map((row) => row[key]));
  const counts = { passed: add('passed'), failed: add('failed'), blocked: add('blocked'), skipped: add('skipped') };
  const total = sum(Object.values(counts));
  return {
    ...counts,
    total,
    passRate: percent(counts.passed, total),
    runs: source === 'automation' ? { passed: add('passedRuns'), failed: add('failedRuns') } : null,
  };
}

/** A run or an API request belongs to the project, not to a module or test cycle, so a filter leaves only manual results. */
export function totalsBySource(rows: readonly ExecutionRow[], isFiltered: boolean): TotalsBySource {
  const of = (source: Source) =>
    isFiltered && source !== 'manual' ? null : totalsOf(source, rows.filter((row) => row.source === source));
  return { manual: of('manual'), automation: of('automation'), apiCollection: of('apiCollection'), apiAdhoc: of('apiAdhoc') };
}

const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0

/** Day index to bucket index. Weeks start on Monday; the first and the last one may be partial. */
export function planBuckets(from: string, days: number): { granularity: Granularity; buckets: { from: string; to: string }[]; bucketOf: (day: number) => number } {
  const granularity: Granularity = days <= MAX_DAILY_BUCKETS ? 'day' : 'week';
  const shift = weekday(from);
  const bucketOf = (day: number) => (granularity === 'day' ? day : Math.floor((day + shift) / 7));
  const buckets: { from: string; to: string }[] = [];
  for (let day = 0; day < days; day++) {
    const date = addDays(from, day);
    const bucket = (buckets[bucketOf(day)] ??= { from: date, to: date });
    bucket.to = date;
  }
  return { granularity, buckets, bucketOf };
}

export function buildExecution(rows: readonly ExecutionRow[], from: string, days: number, isFiltered: boolean) {
  const { granularity, buckets, bucketOf } = planBuckets(from, days);
  const grouped = buckets.map((): ExecutionRow[] => []);
  for (const row of rows) grouped[bucketOf(row.day)].push(row);
  return {
    granularity,
    sources: totalsBySource(rows, isFiltered),
    buckets: buckets.map((bucket, index) => ({ ...bucket, sources: totalsBySource(grouped[index], isFiltered) })),
  };
}

/** Days with at least one manual result, in order. */
export function manualTimeline(rows: readonly ExecutionRow[], from: string) {
  return rows
    .filter((row) => row.source === 'manual')
    .sort((a, b) => a.day - b.day)
    .map((row) => {
      const { runs: _runs, ...totals } = totalsOf('manual', [row]);
      return { date: addDays(from, row.day), ...totals };
    });
}

/** Test cases by their latest result in a period: the population of the overall pass rate. */
export interface LatestCounts {
  passed: number;
  failed: number;
  blocked: number;
  skipped: number;
}

export const executedCases = (latest: LatestCounts): number => latest.passed + latest.failed + latest.blocked + latest.skipped;
export const overallPassRate = (latest: LatestCounts): number | null => percent(latest.passed, executedCases(latest));

export type ExecutionReport = ReturnType<typeof buildExecution>;
