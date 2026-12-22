import { describe, expect, it } from 'vitest';
import { describeCoverage, parseBudget, reviewCoverage } from '@/components/regression/regression-display';
import type { ScoredTestCase, SuiteProposal } from '@/lib/api/regression';

const row = (id: string, reqId: string | null, riskScore: number): ScoredTestCase => ({
  id,
  tcId: id,
  title: id,
  priority: 'LOW',
  requirement: reqId ? { id: reqId, reqId, title: reqId, moduleId: 'm', moduleName: 'M' } : null,
  score: 1,
  neverRun: true,
  lastResult: null,
  riskScore,
  contributions: [],
});

const count = { total: 3, covered: 2, percent: 66 };
const proposal: SuiteProposal = {
  budget: 3,
  maxScore: 100,
  highRiskThreshold: 12,
  totalTestCases: 5,
  neverRunCount: 5,
  selected: [
    { ...row('a', 'R1', 20), selectedFor: 'RISK_COVERAGE' },
    { ...row('b', 'R1', 20), selectedFor: 'SCORE' },
    { ...row('c', 'R2', 11), selectedFor: 'SCORE' },
  ],
  coverage: { highRisk: count, requirements: count, withoutTestCase: [], overBudget: [] },
  alternatives: [row('d', 'R3', 12), row('e', null, 0)],
  notSelectedCount: 2,
};

describe('reviewCoverage', () => {
  it.each([
    ['sameRequirementTwice_countsOnce', ['a', 'b'], 1],
    ['belowThreshold_doesNotCount', ['c'], 0],
    ['alternativeTicked_counts', ['a', 'd', 'e'], 2],
    ['nothingTicked_isZero', [], 0],
  ])('reviewCoverage_%s', (_name, chosen, covered) => {
    expect(reviewCoverage(proposal, new Set(chosen))).toEqual({ covered, total: 3 });
  });

  it('describeCoverage_noHighRisk_claimsNoCoverage', () => {
    expect(describeCoverage({ covered: 0, total: 0 })).toMatch(/no high-risk requirements/);
  });
});

describe('parseBudget', () => {
  it.each([['20', 20], ['', null], ['0', null], ['1.5', null], ['501', null], ['abc', null]])('parseBudget_%s_is%s', (text, expected) => {
    expect(parseBudget(text, 500)).toBe(expected);
  });
});
