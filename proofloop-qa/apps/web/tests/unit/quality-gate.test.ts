import { describe, expect, it } from 'vitest';
import { curlSnippet, githubActionsSnippet } from '@/components/quality-gate/ci-snippets';
import { describePassRateSource, formatMetric } from '@/components/quality-gate/gate-format';
import type { GateMetrics } from '@/lib/api/quality-gate';

const URL = 'https://qa.example.com/api/projects/p1/quality-gate/verdict';

describe('CI snippets', () => {
  it('githubActionsSnippet_anyUrl_readsTokenFromSecretAndFailsUnlessGo', () => {
    const yaml = githubActionsSnippet(URL);

    expect(yaml).toContain('PROOFLOOP_TOKEN: ${{ secrets.PROOFLOOP_TOKEN }}');
    expect(yaml).toContain(URL);
    expect(yaml).toContain('= "GO" ] || exit 1');
  });

  it('githubActionsSnippet_script_isIndentedAsOneBlock', () => {
    const [, script] = githubActionsSnippet(URL).split('run: |\n');

    expect(script.split('\n').every((line) => line.startsWith(' '.repeat(10)))).toBe(true);
    expect(script.split('\n').map((line) => line.slice(10)).join('\n')).toBe(curlSnippet(URL));
  });
});

describe('gate formatting', () => {
  it.each([
    ['overallPassRate', null, 'No data'],
    ['overallPassRate', 0, '0%'],
    ['activeHighDefects', 3, '3'],
  ])('formatMetric_%s_%s_is%s', (metric, value, expected) => {
    expect(formatMetric(metric, value)).toBe(expected);
  });

  it('describePassRateSource_cappedList_namesCyclesAndTheRest', () => {
    const metrics = {
      executedTestCases: 5,
      totalCycles: 3,
      cycles: [{ cycleId: 'CYC-3', name: 'Retest', executed: 2, passed: 1 }],
    } as GateMetrics;

    expect(describePassRateSource(metrics)).toBe(
      'Latest result of 5 executed test case(s), recorded in: CYC-3 Retest (1/2 passed) and 2 more.',
    );
  });
});
