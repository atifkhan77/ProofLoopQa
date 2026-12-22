import type { TestResultPoint } from './score';

/** Below this many results a transition rate says nothing. */
export const MIN_SAMPLE = 5;
/** Only the latest results count, so a test case that was repaired recovers. */
export const WINDOW = 20;
export const FLAKY_RATE = 0.3;
/** One change of result is a break or a fix, not flakiness. */
const MIN_TRANSITIONS = 2;

export interface HistoryPoint extends TestResultPoint {
  source: 'CYCLE' | 'AUTOMATION';
  /** CYC-001 or RUN-001. */
  label: string;
  /** Passed only after an automatic retry. */
  retried?: boolean;
}

export interface Flakiness {
  sample: number;
  transitions: number;
  /** transitions / (sample - 1), or null with fewer than MIN_SAMPLE results. */
  rate: number | null;
  isFlaky: boolean;
}

export interface Regression {
  lastPassedAt: Date;
  /** First failure after the last pass. */
  failingSince: Date;
  consecutiveFailures: number;
}

/** Oldest first; results of the same moment are ordered by label so the outcome is deterministic. */
export const orderHistory = <T extends HistoryPoint>(history: readonly T[]): T[] =>
  [...history].sort((a, b) => a.at.getTime() - b.at.getTime() || a.label.localeCompare(b.label, 'en', { numeric: true }));

/** `ordered` = PASSED/FAILED results, oldest first. */
export function measureFlakiness(ordered: readonly TestResultPoint[]): Flakiness {
  const recent = ordered.slice(-WINDOW);
  const transitions = recent.filter((result, index) => index > 0 && result.status !== recent[index - 1].status).length;
  if (recent.length < MIN_SAMPLE) return { sample: recent.length, transitions, rate: null, isFlaky: false };
  const rate = transitions / (recent.length - 1);
  return {
    sample: recent.length,
    transitions,
    rate: Math.round(rate * 100) / 100,
    isFlaky: rate >= FLAKY_RATE && transitions >= MIN_TRANSITIONS,
  };
}

/** A regression: the latest result is FAILED and the test case has passed before. */
export function findRegression(ordered: readonly TestResultPoint[]): Regression | null {
  const lastPass = ordered.map(({ status }) => status).lastIndexOf('PASSED');
  const failures = ordered.slice(lastPass + 1);
  if (lastPass === -1 || failures.length === 0) return null;
  return { lastPassedAt: ordered[lastPass].at, failingSince: failures[0].at, consecutiveFailures: failures.length };
}

export interface StabilityInput {
  id: string;
  tcId: string;
  title: string;
  history: readonly HistoryPoint[];
}

export function analyseStability(testCases: readonly StabilityInput[]) {
  const analysed = testCases.map(({ history, ...testCase }) => {
    const ordered = orderHistory(history);
    return { ...testCase, flakiness: measureFlakiness(ordered), regression: findRegression(ordered), recent: ordered.slice(-WINDOW) };
  });
  const naturally = (a: { tcId: string }, b: { tcId: string }) => a.tcId.localeCompare(b.tcId, 'en', { numeric: true });
  return {
    measured: analysed.filter(({ flakiness }) => flakiness.rate !== null).length,
    tooFewResults: analysed.filter(({ flakiness }) => flakiness.rate === null && flakiness.sample > 0).length,
    withoutResults: analysed.filter(({ flakiness }) => flakiness.sample === 0).length,
    flaky: analysed
      .filter(({ flakiness }) => flakiness.isFlaky)
      .sort((a, b) => (b.flakiness.rate ?? 0) - (a.flakiness.rate ?? 0) || b.flakiness.sample - a.flakiness.sample || naturally(a, b))
      .map(({ regression: _regression, ...rest }) => rest),
    regressions: analysed
      .flatMap(({ regression, ...rest }) => (regression ? [{ ...rest, regression }] : []))
      .sort((a, b) => b.regression.failingSince.getTime() - a.regression.failingSince.getTime() || naturally(a, b)),
  };
}

/** One entry of a run's Playwright report that belongs to a generated script. */
export interface AutomationRow {
  testCaseId: string;
  runKey: string;
  runId: string;
  at: Date;
  status: string;
}

/**
 * One result per test case and run. A script can hold several tests: one failure fails the test
 * case; skipped tests alone give no result.
 */
export function toAutomationHistory(rows: readonly AutomationRow[]): Array<{ testCaseId: string; point: HistoryPoint }> {
  const groups = new Map<string, AutomationRow[]>();
  for (const row of rows) {
    const key = `${row.runKey}|${row.testCaseId}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.values()].flatMap((group) => {
    const has = (status: string) => group.some((row) => row.status === status);
    if (!has('failed') && !has('passed') && !has('flaky')) return [];
    const { testCaseId, runId, at } = group[0];
    const status = has('failed') ? 'FAILED' : 'PASSED';
    const retried = status === 'PASSED' && has('flaky');
    return [{ testCaseId, point: { status, at, source: 'AUTOMATION' as const, label: runId, ...(retried ? { retried } : {}) } }];
  });
}
