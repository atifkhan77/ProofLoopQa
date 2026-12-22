import type { SecretMasker } from '../secrets';

const MAX_RESULTS = 500;
const MAX_ERROR_CHARS = 2_000;

export interface TestResult {
  title: string;
  file: string;
  project: string;
  status: 'passed' | 'failed' | 'flaky' | 'skipped';
  durationMs: number;
  error?: string;
}

/** The parts of Playwright's JSON report that the worker reads. */
export interface JsonReport {
  suites?: JsonSuite[];
  errors?: Array<{ message?: string }>;
}

interface JsonAttachment {
  name: string;
  contentType: string;
  path?: string;
}

interface JsonTestRun {
  duration?: number;
  error?: { message?: string };
  errors?: Array<{ message?: string }>;
  attachments?: JsonAttachment[];
}

interface JsonTest {
  projectName?: string;
  status?: 'expected' | 'unexpected' | 'flaky' | 'skipped';
  results?: JsonTestRun[];
}

interface JsonSpec {
  title: string;
  file?: string;
  tests?: JsonTest[];
}

interface JsonSuite {
  title: string;
  file?: string;
  specs?: JsonSpec[];
  suites?: JsonSuite[];
}

const STATUS: Record<NonNullable<JsonTest['status']>, TestResult['status']> = {
  expected: 'passed',
  unexpected: 'failed',
  flaky: 'flaky',
  skipped: 'skipped',
};

const stripAnsi = (text: string) => text.replace(/\u001b\[[0-9;]*m/g, '');

/**
 * Masks first, then shortens: cutting first could leave half a secret that no longer matches.
 * Half an emoji at the cut is dropped, because Postgres rejects it.
 */
const cleanMessage = (message: string, masker: SecretMasker) =>
  masker.mask(stripAnsi(message)).slice(0, MAX_ERROR_CHARS).replace(/[\uD800-\uDBFF]$/, '');

export function parseReport(content: Buffer | null): JsonReport | null {
  if (!content) return null;
  try {
    const report: unknown = JSON.parse(content.toString('utf8'));
    return typeof report === 'object' && report !== null ? (report as JsonReport) : null;
  } catch {
    return null; // truncated or not JSON: the caller reports a missing report
  }
}

function toResult(test: JsonTest, titles: string[], file: string, masker: SecretMasker): TestResult {
  const runs = test.results ?? [];
  const last = runs.at(-1);
  const status = STATUS[test.status ?? 'skipped'] ?? 'skipped';
  const message = last?.error?.message ?? last?.errors?.[0]?.message;
  return {
    title: masker.mask(titles.join(' › ')),
    file: masker.mask(file),
    project: masker.mask(test.projectName ?? ''),
    status,
    durationMs: runs.reduce((sum, run) => sum + (run.duration ?? 0), 0),
    ...(message && status === 'failed' ? { error: cleanMessage(message, masker) } : {}),
  };
}

/** Flattens a report to one entry per test and project, with secrets masked. */
export function collectResults(report: JsonReport, prefix: string, masker: SecretMasker): TestResult[] {
  const results: TestResult[] = [];
  const walk = (suite: JsonSuite, parents: string[]) => {
    const titles = suite.file && suite.title === suite.file ? parents : [...parents, suite.title].filter(Boolean);
    for (const spec of suite.specs ?? []) {
      const file = `${prefix}${spec.file ?? suite.file ?? ''}`;
      for (const test of spec.tests ?? []) results.push(toResult(test, [...titles, spec.title], file, masker));
    }
    for (const child of suite.suites ?? []) walk(child, titles);
  };
  for (const suite of report.suites ?? []) walk(suite, []);
  return results;
}

export const reportErrors = (report: JsonReport, masker: SecretMasker): string[] =>
  (report.errors ?? []).flatMap((error) => (error.message ? [cleanMessage(error.message, masker)] : []));

export interface RunSummary {
  status: 'PASSED' | 'FAILED';
  passedCount: number;
  failedCount: number;
  skippedCount: number;
  results: TestResult[];
  /** Why the run failed when no individual test did. */
  reason: string | null;
}

export interface RunFacts {
  exitCode: number | null;
  timedOut: boolean;
  /** Every suite that ran produced a readable report without global errors. */
  reportsOk: boolean;
}

/** A run passes only when the process, the reports and at least one test all agree. */
export function summarize(results: TestResult[], facts: RunFacts): RunSummary {
  const count = (...statuses: Array<TestResult['status']>) => results.filter((r) => statuses.includes(r.status)).length;
  const passedCount = count('passed', 'flaky');
  const failedCount = count('failed');
  let reason: string | null = null;
  if (facts.timedOut) reason = 'Run timed out and was stopped';
  else if (!facts.reportsOk) reason = 'A test suite did not produce a complete report (see the log above)';
  else if (failedCount === 0 && facts.exitCode !== 0) reason = `The test process exited with code ${facts.exitCode ?? 'n/a'}`;
  else if (failedCount === 0 && passedCount === 0) reason = 'No test passed (all skipped or none found); run marked FAILED';
  return {
    status: reason === null && failedCount === 0 ? 'PASSED' : 'FAILED',
    passedCount,
    failedCount,
    skippedCount: count('skipped'),
    results: results.slice(0, MAX_RESULTS),
    reason,
  };
}
