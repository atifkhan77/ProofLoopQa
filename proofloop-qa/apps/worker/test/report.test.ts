import { describe, expect, it } from 'vitest';
import { createSecretMasker } from '../src/secrets';
import { collectResults, parseReport, reportErrors, summarize, type TestResult } from '../src/sandbox/report';

const noSecrets = createSecretMasker([]);
const ok = { exitCode: 0, timedOut: false, reportsOk: true };
const result = (status: TestResult['status']): TestResult => ({ title: 't', file: 'f', project: 'p', status, durationMs: 1 });

describe('collectResults', () => {
  it('collectResults_withNestedSuites_flattensTitlesAndMasksSecrets', () => {
    const report = {
      suites: [{
        title: 'a.spec.ts',
        file: 'a.spec.ts',
        suites: [{
          title: 'Login',
          file: 'a.spec.ts',
          specs: [{
            title: 'as hunter22',
            file: 'a.spec.ts',
            tests: [{ projectName: 'chromium', status: 'unexpected' as const, results: [{ duration: 5 }, { duration: 7, error: { message: '\u001b[31mgot hunter22\u001b[0m' } }] }],
          }],
        }],
      }],
    };
    expect(collectResults(report, 'repo/', createSecretMasker(['hunter22']))).toEqual([
      { title: 'Login › as ***', file: 'repo/a.spec.ts', project: 'chromium', status: 'failed', durationMs: 12, error: 'got ***' },
    ]);
  });

  it('reportErrors_withSecretAtTheLengthLimit_leavesNoPartOfIt', () => {
    const message = `${'x'.repeat(1_995)}hunter22`;
    expect(reportErrors({ errors: [{ message }] }, createSecretMasker(['hunter22']))[0]).not.toContain('hunt');
  });

  it('reportErrors_withEmojiAtTheLengthLimit_dropsItWhole', () => {
    const message = `${'x'.repeat(1_999)}😀`;
    expect(reportErrors({ errors: [{ message }] }, noSecrets)).toEqual(['x'.repeat(1_999)]);
  });

  it.each([['missing', null], ['truncated', '{"suites": ['], ['notAnObject', '3']])('parseReport_%s_returnsNull', (_name, content) => {
    expect(parseReport(content === null ? null : Buffer.from(content))).toBeNull();
  });

  it('collectResults_emptyReport_returnsNoResults', () => {
    expect(collectResults({}, '', noSecrets)).toEqual([]);
  });
});

describe('summarize', () => {
  it.each([
    ['allPassed_isPassed', [result('passed'), result('flaky'), result('skipped')], ok, 'PASSED', null],
    ['oneFailed_isFailedWithoutExtraReason', [result('passed'), result('failed')], { ...ok, exitCode: 1 }, 'FAILED', null],
    ['onlySkipped_isFailed', [result('skipped')], ok, 'FAILED', /No test passed/],
    ['nonZeroExit_isFailed', [result('passed')], { ...ok, exitCode: 1 }, 'FAILED', /exited with code 1/],
    ['timeout_isFailed', [result('passed')], { ...ok, exitCode: null, timedOut: true }, 'FAILED', /timed out/],
    ['missingReport_isFailed', [result('passed')], { ...ok, reportsOk: false }, 'FAILED', /complete report/],
  ] as const)('summarize_%s', (_name, results, facts, status, reason) => {
    const summary = summarize([...results], facts);
    expect(summary.status).toBe(status);
    if (reason) expect(summary.reason).toMatch(reason);
    else expect(summary.reason).toBeNull();
  });
});
