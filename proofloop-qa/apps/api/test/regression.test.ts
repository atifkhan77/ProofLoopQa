import { describe, expect, it } from 'vitest';
import { classify, compareCycles, type CycleResult } from '../src/services/regression/compare';
import {
  decayedFailures,
  maxScore,
  rankTestCases,
  scoreTestCase,
  type ScorableTestCase,
  type ScoreFactor,
  type TestResultPoint,
} from '../src/services/regression/score';
import { selectSuite, type RequirementRisk } from '../src/services/regression/selection';
import {
  analyseStability,
  findRegression,
  measureFlakiness,
  toAutomationHistory,
  type AutomationRow,
  type HistoryPoint,
} from '../src/services/regression/stability';
import { compareQuerySchema, selectionSchema } from '../src/validations/regression.validation';

const NOW = new Date('2026-06-30T00:00:00Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000);
const result = (status: 'PASSED' | 'FAILED', days: number): TestResultPoint => ({ status, at: daysAgo(days) });

const requirementOf = (reqId: string) => ({ id: `id-${reqId}`, reqId, title: reqId, moduleId: 'm1', moduleName: 'Payments' });

const testCase = (tcId: string, overrides: Partial<ScorableTestCase> = {}): ScorableTestCase => ({
  id: `id-${tcId}`,
  tcId,
  title: tcId,
  priority: 'LOW',
  requirement: null,
  riskScores: [],
  results: [result('PASSED', 0)],
  openDefects: [],
  ...overrides,
});

const pointsOf = (input: ScorableTestCase, factor: ScoreFactor, changes: Parameters<typeof scoreTestCase>[2] = null) =>
  scoreTestCase(input, NOW, changes).contributions.find((item) => item.factor === factor);

describe('scoreTestCase', () => {
  it('scoreTestCase_everythingAtWorst_reachesTheMaximum', () => {
    const worst = testCase('TC-1', {
      priority: 'HIGH',
      requirement: requirementOf('REQ-1'),
      riskScores: [25, 4],
      results: Array.from({ length: 20 }, () => result('FAILED', 0)),
      openDefects: ['CRITICAL', 'CRITICAL'],
    });

    const { score, contributions } = scoreTestCase(worst, NOW, null);

    expect(contributions.map(({ factor, points }) => [factor, points])).toEqual([
      ['requirementRisk', 35],
      ['failureHistory', 25],
      ['openDefects', 20],
      ['staleness', 0],
      ['priority', 10],
    ]);
    expect(score).toBe(90);
    expect(maxScore(false)).toBe(100);
    expect(maxScore(true)).toBe(140);
  });

  it('scoreTestCase_anyInput_contributionsAddUpToScore', () => {
    const mixed = testCase('TC-1', {
      priority: 'MEDIUM',
      requirement: requirementOf('REQ-1'),
      riskScores: [7],
      results: [result('FAILED', 11), result('PASSED', 3)],
      openDefects: ['HIGH', 'LOW'],
    });

    const { score, contributions } = scoreTestCase(mixed, NOW, null);

    expect(contributions.reduce((sum, { points }) => sum + points, 0)).toBeCloseTo(score, 5);
  });

  it('scoreTestCase_neverRun_isFlaggedAndNotTreatedAsPassing', () => {
    const scored = scoreTestCase(testCase('TC-1', { results: [] }), NOW, null);

    expect(scored).toMatchObject({ neverRun: true, lastResult: null, score: 10 });
    expect(scored.contributions).toContainEqual({ factor: 'staleness', points: 10, max: 10, reason: 'Never executed' });
    expect(scored.contributions.find(({ factor }) => factor === 'failureHistory')?.reason).toMatch(/unknown/);
  });

  it.each([
    ['closedRisksOnly_scoreZero', [0, 0], 0, /closed/],
    ['noRisks_scoreZero', [], 0, /no recorded risks/],
    ['highestRiskCounts', [4, 20, 9], 28, /20 of 25/],
  ])('requirementRisk_%s', (_name, riskScores, points, reason) => {
    const actual = pointsOf(testCase('TC-1', { requirement: requirementOf('REQ-1'), riskScores }), 'requirementRisk');

    expect(actual?.points).toBe(points);
    expect(actual?.reason).toMatch(reason);
  });

  it.each([
    ['day0', 0, 1],
    ['halfLife', 30, 0.5],
    ['twoHalfLives', 60, 0.25],
    ['clockSkewInFuture_countsAsToday', -1, 1],
  ])('decayedFailures_%s', (_name, age, expected) => {
    expect(decayedFailures([result('FAILED', age), result('PASSED', 0)], NOW)).toBeCloseTo(expected, 5);
  });

  it.each([
    ['requirementChanged', { moduleIds: new Set<string>(), requirementIds: new Set(['id-REQ-1']) }, 40],
    ['bothChanged_requirementWins', { moduleIds: new Set(['m1']), requirementIds: new Set(['id-REQ-1']) }, 40],
    ['onlyModuleChanged', { moduleIds: new Set(['m1']), requirementIds: new Set<string>() }, 30],
    ['otherModuleChanged', { moduleIds: new Set(['m2']), requirementIds: new Set<string>() }, 0],
  ])('changeImpact_%s', (_name, changes, points) => {
    expect(pointsOf(testCase('TC-1', { requirement: requirementOf('REQ-1') }), 'changeImpact', changes)?.points).toBe(points);
  });
});

describe('rankTestCases', () => {
  it('rankTestCases_equalScores_orderNaturallyByIdWhateverTheInputOrder', () => {
    const cases = ['TC-10', 'TC-2', 'TC-1'].map((tcId) => testCase(tcId));

    const order = (input: ScorableTestCase[]) => rankTestCases(input, NOW, null).map(({ tcId }) => tcId);

    expect(order(cases)).toEqual(['TC-1', 'TC-2', 'TC-10']);
    expect(order([...cases].reverse())).toEqual(['TC-1', 'TC-2', 'TC-10']);
  });
});

describe('selectSuite', () => {
  const risky = (reqId: string, riskScore: number): RequirementRisk => ({ id: `id-${reqId}`, reqId, title: reqId, riskScore });
  const linked = (tcId: string, reqId: string, riskScore: number, overrides: Partial<ScorableTestCase> = {}) =>
    testCase(tcId, { requirement: requirementOf(reqId), riskScores: [riskScore], ...overrides });
  const rank = (cases: ScorableTestCase[]) => rankTestCases(cases, NOW, null);
  const loudFailure = { openDefects: ['CRITICAL'], results: [result('FAILED', 0)], priority: 'HIGH' };

  it('selectSuite_tightBudget_coversEachHighRiskRequirementBeforeHigherScores', () => {
    const ranked = rank([
      linked('TC-1', 'REQ-1', 25, loudFailure),
      linked('TC-2', 'REQ-1', 25, loudFailure),
      linked('TC-3', 'REQ-2', 12),
      testCase('TC-4', loudFailure),
    ]);

    const { selected, coverage } = selectSuite(ranked, [risky('REQ-1', 25), risky('REQ-2', 12)], 3);

    expect(selected.map(({ tcId, selectedFor }) => [tcId, selectedFor])).toEqual([
      ['TC-1', 'RISK_COVERAGE'],
      ['TC-3', 'RISK_COVERAGE'],
      ['TC-2', 'SCORE'],
    ]);
    expect(coverage.highRisk).toEqual({ total: 2, covered: 2, percent: 100 });
  });

  it('selectSuite_budgetTooSmallOrNoTests_statesWhatIsNotCovered', () => {
    const ranked = rank([linked('TC-1', 'REQ-1', 20), linked('TC-2', 'REQ-2', 15)]);

    const { selected, coverage } = selectSuite(ranked, [risky('REQ-1', 20), risky('REQ-2', 15), risky('REQ-3', 25), risky('REQ-4', 2)], 1);

    expect(selected.map(({ tcId }) => tcId)).toEqual(['TC-1']);
    expect(coverage.withoutTestCase.map(({ reqId }) => reqId)).toEqual(['REQ-3']);
    expect(coverage.overBudget.map(({ reqId }) => reqId)).toEqual(['REQ-2']);
    expect(coverage.highRisk).toEqual({ total: 3, covered: 1, percent: 33 });
    expect(coverage.requirements).toEqual({ total: 4, covered: 1, percent: 25 });
  });

  it('selectSuite_nothingToCover_percentIsNullNotHundred', () => {
    const { selected, coverage } = selectSuite(rank([testCase('TC-1')]), [], 10);

    expect(selected).toHaveLength(1);
    expect(coverage.highRisk).toEqual({ total: 0, covered: 0, percent: null });
  });
});

/** "PPF" -> oldest first, one result per day. */
const sequence = (text: string): HistoryPoint[] =>
  [...text].map((letter, index) => ({
    status: letter === 'P' ? 'PASSED' : 'FAILED',
    at: daysAgo(text.length - index),
    source: 'CYCLE',
    label: `CYC-${index}`,
  }));

describe('measureFlakiness', () => {
  it.each([
    ['fourResults_isNull', 'PFPF', null, false],
    ['alternating_isFlaky', 'PFPFP', 1, true],
    ['alwaysPassing_isStable', 'PPPPP', 0, false],
    ['alwaysFailing_isStable', 'FFFFF', 0, false],
    ['oneBreak_isNotFlaky', 'PPPPF', 0.25, false],
    ['twoTransitionsInSix_isFlaky', 'PPFPPP', 0.4, true],
    ['oldNoiseOutsideWindow_isForgotten', `PFPFPF${'P'.repeat(20)}`, 0, false],
  ])('measureFlakiness_%s', (_name, text, rate, isFlaky) => {
    expect(measureFlakiness(sequence(text))).toMatchObject({ rate, isFlaky });
  });
});

describe('findRegression', () => {
  it('findRegression_failedAfterPass_reportsFirstFailureSinceLastPass', () => {
    const history = sequence('FPPFF');

    expect(findRegression(history)).toEqual({ lastPassedAt: history[2].at, failingSince: history[3].at, consecutiveFailures: 2 });
  });

  it.each([['neverPassed', 'FFF'], ['latestPassed', 'PFP'], ['noResults', '']])('findRegression_%s_isNull', (_name, text) => {
    expect(findRegression(sequence(text))).toBeNull();
  });
});

describe('analyseStability', () => {
  it('analyseStability_mixedHistories_countsWhatCouldNotBeMeasured', () => {
    const input = (tcId: string, text: string) => ({ id: tcId, tcId, title: tcId, history: sequence(text).reverse() });

    const analysis = analyseStability([input('TC-1', 'PFPFP'), input('TC-2', 'PF'), input('TC-3', ''), input('TC-4', 'PPPPP')]);

    expect(analysis).toMatchObject({ measured: 2, tooFewResults: 1, withoutResults: 1 });
    expect(analysis.flaky.map(({ tcId }) => tcId)).toEqual(['TC-1']);
    expect(analysis.regressions.map(({ tcId }) => tcId)).toEqual(['TC-2']);
  });
});

describe('toAutomationHistory', () => {
  const row = (runKey: string, status: string): AutomationRow => ({ testCaseId: 'tc', runKey, runId: runKey, at: NOW, status });

  it.each([
    ['oneFailedTest_failsTheTestCase', ['passed', 'failed'], [{ status: 'FAILED' }]],
    ['passedOnRetry_isPassedAndMarked', ['flaky'], [{ status: 'PASSED', retried: true }]],
    ['skippedOnly_givesNoResult', ['skipped'], []],
    ['passedAndSkipped_isPassed', ['skipped', 'passed'], [{ status: 'PASSED' }]],
  ])('toAutomationHistory_%s', (_name, statuses, expected) => {
    const points = toAutomationHistory(statuses.map((status) => row('RUN-1', status))).map(({ point }) => point);

    expect(points).toHaveLength(expected.length);
    expect(points).toMatchObject(expected);
  });

  it('toAutomationHistory_sameRunIdInTwoSuites_staysTwoResults', () => {
    const rows = [
      { ...row('uuid-a', 'passed'), runId: 'RUN-001' },
      { ...row('uuid-b', 'failed'), runId: 'RUN-001' },
    ];

    expect(toAutomationHistory(rows)).toHaveLength(2);
  });
});

describe('compareCycles', () => {
  it.each([
    ['PASSED', 'FAILED', 'newlyFailing'],
    ['FAILED', 'FAILED', 'stillFailing'],
    ['FAILED', 'PASSED', 'fixed'],
    ['PASSED', 'PASSED', 'stillPassing'],
    ['FAILED', 'PENDING', 'notComparable'],
    ['SKIPPED', 'FAILED', 'notComparable'],
    [null, 'FAILED', 'added'],
    ['PASSED', null, 'removed'],
  ])('classify_%sThen%s_is%s', (base, target, expected) => {
    expect(classify(base, target)).toBe(expected);
  });

  it('compareCycles_overlappingCycles_putsEveryTestCaseInExactlyOneGroup', () => {
    const row = (tcId: string, status: string): CycleResult => ({ testCaseId: tcId, tcId, title: tcId, status });

    const groups = compareCycles([row('TC-1', 'PASSED'), row('TC-2', 'PASSED')], [row('TC-10', 'PENDING'), row('TC-9', 'PASSED'), row('TC-1', 'FAILED')]);

    expect(groups.newlyFailing).toEqual([{ testCaseId: 'TC-1', tcId: 'TC-1', title: 'TC-1', baseStatus: 'PASSED', targetStatus: 'FAILED' }]);
    expect(groups.added.map(({ tcId }) => tcId)).toEqual(['TC-9', 'TC-10']);
    expect(groups.removed.map(({ tcId }) => tcId)).toEqual(['TC-2']);
    expect(Object.values(groups).flat()).toHaveLength(4);
  });
});

describe('validation', () => {
  it.each([[0], [1.5], [501], ['10']])('selectionSchema_budget%s_isRejected', (budget) => {
    expect(selectionSchema.safeParse({ budget }).success).toBe(false);
  });

  it('selectionSchema_repeatedIds_areCollapsed', () => {
    expect(selectionSchema.parse({ budget: 5, changedModuleIds: ['a', 'a'] })).toEqual({ budget: 5, changedModuleIds: ['a'], changedRequirementIds: [] });
  });

  it('compareQuerySchema_sameCycleTwice_isRejected', () => {
    expect(compareQuerySchema.safeParse({ base: 'a', target: 'a' }).success).toBe(false);
  });
});
