import { z } from 'zod';
import { classifyText } from './classifier';
import { maskSecrets } from './secrets';
import { normaliseMessage, signatureOf } from './signature';
import { cleanTerminalText, cutEnd, keepEnds, toLines } from './text';
import type { EvidenceSource, Failure } from './types';

const MAX_ERROR_CHARS = 4_000;
const MAX_LOG_CHARS = 100_000;
const MAX_NAME_CHARS = 300;
const MAX_FAILURES = 200;

const resultSchema = z.object({
  title: z.string(),
  file: z.string().catch(''),
  project: z.string().catch(''),
  status: z.enum(['passed', 'failed', 'flaky', 'skipped']),
  durationMs: z.number().catch(0),
  error: z.string().optional().catch(undefined),
});
export type RunTestResult = z.infer<typeof resultSchema>;

/** The stored column is untyped JSON: entries of another shape are left out. */
export function parseResults(results: unknown): RunTestResult[] {
  if (!Array.isArray(results)) return [];
  return results.flatMap((item) => {
    const parsed = resultSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

/** Masked before anything is cut: half a secret would no longer be recognised. */
const cleanText = (text: string, max: number) => keepEnds(maskSecrets(cleanTerminalText(text)), max);
export const cleanLog = (logs: string | null): string => cleanText(logs ?? '', MAX_LOG_CHARS);

export interface RunFailure extends Failure {
  project: string;
  /** Cleaned error text and its form without variable parts. */
  message: string;
  normalised: string;
}

export function toFailure(test: { title: string; file: string; project: string } | null, message: string, source: EvidenceSource): RunFailure {
  const title = test ? cutEnd(maskSecrets(test.title), MAX_NAME_CHARS) : null;
  const { category, confidence, excerpt } = classifyText(message, source);
  // Without a message nothing shows that two tests share a cause, so each test stays on its own.
  const normalised = normaliseMessage(message) || `(no error message) ${title ?? 'run'}`;
  return {
    title,
    file: test ? cutEnd(test.file, MAX_NAME_CHARS) || null : null,
    project: test?.project ?? '',
    category,
    confidence,
    signature: signatureOf(category, normalised),
    evidence: excerpt ? { source, excerpt } : null,
    message,
    normalised,
  };
}

const FAILURE_HEADER = /^\s{0,8}\d{1,5}\)\s(?:\[([^\]]{1,80})\]\s›\s)?([^›]{1,300}):\d{1,9}:\d{1,9}\s›\s(.{1,450})$/;
const RETRY_HEADER = /^\s{0,8}Retry #\d{1,3}\b/;
const SUMMARY = /^\s{0,8}\d{1,6} (?:failed|flaky|skipped|did not run|passed)\b|^\s{0,8}Slow test file:|^\[runner\] /;

/** Failure blocks that Playwright's list reporter prints: "1) [chromium] › a.spec.ts:3:1 › title ───". */
export function parsePlaywrightLog(log: string): RunFailure[] {
  const blocks: Array<{ test: { title: string; file: string; project: string }; lines: string[]; isOpen: boolean }> = [];
  for (const line of toLines(log)) {
    const header = FAILURE_HEADER.exec(line);
    const current = blocks.at(-1);
    if (header) {
      if (blocks.length >= MAX_FAILURES) break;
      const title = header[3].replace(/[\s─]+$/, '');
      blocks.push({ test: { project: header[1] ?? '', file: header[2].trim(), title }, lines: [], isOpen: true });
    } else if (current?.isOpen) {
      if (SUMMARY.test(line) || RETRY_HEADER.test(line)) current.isOpen = false;
      else current.lines.push(line);
    }
  }
  return blocks.map(({ test, lines }) => toFailure(test, cutEnd(lines.join('\n').trim(), MAX_ERROR_CHARS), 'TEST_ERROR'));
}

const RUNNER_LINE = /^\[(?:runner|playwright)\] /;

/** Cause of a run that failed as a whole: first what the runner itself reported, then the other output. */
export function classifyLog(log: string): RunFailure | null {
  if (!log.trim()) return null;
  const runnerLines = toLines(log).filter((line) => RUNNER_LINE.test(line));
  const fromRunner = toFailure(null, runnerLines.join('\n'), 'RUNNER');
  if (fromRunner.category !== 'UNKNOWN') return withOwnSignature(fromRunner);
  return withOwnSignature(toFailure(null, log, 'LOG'));
}

/** A whole log differs in every run; only the matched lines can be compared. */
function withOwnSignature(failure: RunFailure): RunFailure {
  const normalised = normaliseMessage(failure.evidence?.excerpt ?? '');
  return { ...failure, normalised, signature: signatureOf(failure.category, normalised) };
}

export interface RunFailures {
  failures: RunFailure[];
  missing: string[];
}

const failuresFromResults = (results: readonly RunTestResult[]) =>
  results
    .filter((result) => result.status === 'failed')
    .slice(0, MAX_FAILURES)
    .map((result) => toFailure(result, cleanText(result.error ?? '', MAX_ERROR_CHARS), 'TEST_ERROR'));

function describeMissing(results: readonly RunTestResult[], failures: readonly RunFailure[], log: string): string[] {
  const missing: string[] = [];
  const silent = results.filter((result) => result.status === 'failed' && !result.error?.trim()).length;
  if (results.length === 0) missing.push('No per-test results were stored for this run.');
  if (silent > 0) missing.push(`${silent} failed test${silent === 1 ? ' has' : 's have'} no error message.`);
  if (!log.trim()) missing.push('No console log was stored for this run.');
  if (failures.some((failure) => failure.category === 'UNKNOWN' && failure.message.trim())) {
    missing.push('Some error text does not match any known failure pattern and needs to be read by a person.');
  }
  return missing;
}

/**
 * Failures of one finished run. Per-test results are the best source; the log is used when they are
 * absent or say nothing.
 */
export function collectFailures(run: { results: unknown; logs: string | null }): RunFailures {
  const results = parseResults(run.results);
  const log = cleanLog(run.logs);
  let failures = failuresFromResults(results);
  if (failures.length === 0) failures = parsePlaywrightLog(log);
  if (failures.every((failure) => failure.category === 'UNKNOWN')) {
    const fromLog = classifyLog(log);
    if (fromLog && (fromLog.category !== 'UNKNOWN' || failures.length === 0)) failures = [fromLog, ...failures];
  }
  return { failures, missing: describeMissing(results, failures, log) };
}
