import { parseResults, type RunTestResult } from './run-failures';
import { maskSecrets } from './secrets';

const MAX_LISTED_TESTS = 50;
/** The worker stores at most this many results per run (apps/worker/src/sandbox/report.ts). */
const RESULT_LIMIT = 500;

export interface ComparableRun {
  id: string;
  runId: string;
  createdAt: Date;
  startTime: Date | null;
  endTime: Date | null;
  environmentId: string | null;
  projectEnvironment: { name: string } | null;
  results: unknown;
}

export interface TestChange {
  title: string;
  file: string;
  project: string;
  /** State in the baseline; null = the test did not exist there. */
  previousStatus: RunTestResult['status'] | null;
}

export interface RunComparison {
  /** Last passing run before this one; null when there is none, and then nothing else is known. */
  baseline: { executionId: string; runId: string; createdAt: string } | null;
  newFailures: TestChange[];
  newFailureCount: number;
  /** Tests of the baseline without a result in this run. null when a result list was cut off. */
  notRunCount: number | null;
  duration: { currentMs: number | null; baselineMs: number | null; changePercent: number | null };
  environment: { changed: boolean; current: string | null; baseline: string | null };
}

const durationOf = ({ startTime, endTime }: ComparableRun) => (startTime && endTime ? Math.max(0, endTime.getTime() - startTime.getTime()) : null);
const keyOf = (result: RunTestResult) => `${result.project}|${result.file}|${result.title}`;
const environmentOf = (run: ComparableRun) => run.projectEnvironment?.name ?? null;

function compareDuration(current: ComparableRun, baseline: ComparableRun | null): RunComparison['duration'] {
  const currentMs = durationOf(current);
  const baselineMs = baseline && durationOf(baseline);
  const changePercent = currentMs !== null && baselineMs ? Math.round(((currentMs - baselineMs) / baselineMs) * 100) : null;
  return { currentMs, baselineMs, changePercent };
}

export function compareRuns(current: ComparableRun, baseline: ComparableRun | null): RunComparison {
  const duration = compareDuration(current, baseline);
  const environment = { changed: false, current: environmentOf(current), baseline: null };
  if (!baseline) return { baseline: null, newFailures: [], newFailureCount: 0, notRunCount: null, duration, environment };

  const now = parseResults(current.results);
  const before = parseResults(baseline.results);
  const previous = new Map(before.map((result) => [keyOf(result), result.status]));
  const executed = new Set(now.map(keyOf));
  const newFailures = now
    .filter((result) => result.status === 'failed')
    .map((result) => ({
      title: maskSecrets(result.title),
      file: result.file,
      project: result.project,
      previousStatus: previous.get(keyOf(result)) ?? null,
    }));
  const isComplete = now.length < RESULT_LIMIT && before.length < RESULT_LIMIT;
  return {
    baseline: { executionId: baseline.id, runId: baseline.runId, createdAt: baseline.createdAt.toISOString() },
    newFailures: newFailures.slice(0, MAX_LISTED_TESTS),
    newFailureCount: newFailures.length,
    notRunCount: isComplete ? before.filter((result) => !executed.has(keyOf(result))).length : null,
    duration,
    environment: {
      changed: current.environmentId !== baseline.environmentId,
      current: environmentOf(current),
      baseline: environmentOf(baseline),
    },
  };
}
