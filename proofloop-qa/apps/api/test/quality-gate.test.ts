import { describe, expect, it } from 'vitest';
import { compareEvaluations, type ComparedEvaluation } from '../src/services/quality-gate/comparison';
import { DEFAULT_CONFIG } from '../src/services/quality-gate/config.service';
import { evaluateGate, type GateConfig, type GateRisk, type GateSnapshot } from '../src/services/quality-gate/evaluate';
import { gateMessage } from '../src/services/quality-gate/notification';
import { createEvaluationSchema, upsertQualityGateConfigSchema } from '../src/validations/quality-gate.validation';

const EMPTY: GateSnapshot = {
  requirements: { total: 0, covered: 0 },
  activeDefects: { critical: 0, high: 0 },
  risks: [],
  totalTestCases: 0,
  latestResults: [],
};
const evaluate = (snapshot: Partial<GateSnapshot> = {}, config: Partial<GateConfig> = {}) =>
  evaluateGate({ ...EMPTY, ...snapshot }, { ...DEFAULT_CONFIG, ...config });

const results = (passed: number, executed: number) => ({
  totalTestCases: executed,
  latestResults: [{ cycleId: 'CYC-1', name: 'Sprint 1', executed, passed }],
});

const risk = (overrides: Partial<GateRisk> = {}): GateRisk => ({
  title: 'Outage',
  level: 'CRITICAL',
  impact: 5,
  riskScore: 25,
  status: 'OPEN',
  residualProbability: null,
  residualImpact: null,
  hasPassingTest: false,
  ...overrides,
});

describe('evaluateGate without data', () => {
  it('evaluateGate_emptyProjectWithDefaults_isGoWithNullRatesAndWarnings', () => {
    const result = evaluate();

    expect(result).toMatchObject({ status: 'GO', isReleaseReady: true, hasEvidence: false, blockingReasons: [] });
    expect(result.metrics).toMatchObject({ overallPassRate: null, requirementCoverageRate: null });
    expect(result.criteria.passRate).toMatchObject({ required: false, passed: true, current: 'No data' });
    expect(result.warnings).toHaveLength(2);
    expect(result.warnings[0]).toMatch(/no evidence/i);
  });

  it.each([
    ['minPassRate', { minPassRate: 1 }, 'passRate'],
    ['minRequirementCoverage', { minRequirementCoverage: 1 }, 'requirementCoverage'],
    ['requireFullCoverage', { requireFullCoverage: true }, 'fullCoverage'],
  ])('evaluateGate_%sEnforcedWithoutData_blocks', (_name, config, criterion) => {
    const result = evaluate({}, config);

    expect(result.status).toBe('NO_GO');
    expect(result.metrics.failedCriteria).toEqual([criterion]);
    expect(result.blockingReasons).toHaveLength(1);
  });
});

describe('evaluateGate thresholds', () => {
  it.each([
    ['atMinimum_passes', 90, 100, 90, true],
    ['belowMinimum_blocks', 89, 100, 90, false],
    ['roundingWouldReachMinimum_blocks', 899, 1000, 90, false],
    ['oneFailureAtFullMinimum_blocks', 999, 1000, 100, false],
    ['nothingPassedAndNotEnforced_passes', 0, 10, 0, true],
    ['nothingPassedAndEnforced_blocks', 0, 10, 1, false],
  ])('passRate_%s', (_name, passed, executed, minPassRate, expected) => {
    expect(evaluate(results(passed, executed), { minPassRate }).criteria.passRate.passed).toBe(expected);
  });

  it('rates_everyWholePercentage_areExact', () => {
    const rates = Array.from({ length: 101 }, (_, passed) => evaluate(results(passed, 100)).metrics.overallPassRate);

    expect(rates).toEqual(Array.from({ length: 101 }, (_, passed) => passed));
  });

  it.each([
    ['atMinimum_passes', 4, 80, true],
    ['belowMinimum_blocks', 3, 80, false],
  ])('requirementCoverage_%s', (_name, covered, minRequirementCoverage, expected) => {
    const result = evaluate({ requirements: { total: 5, covered } }, { minRequirementCoverage });

    expect(result.criteria.requirementCoverage.passed).toBe(expected);
  });

  it.each([
    [5, true],
    [4, false],
  ])('fullCoverage_%iOf5Covered_passedIs%s', (covered, expected) => {
    const result = evaluate({ requirements: { total: 5, covered } }, { requireFullCoverage: true });

    expect(result.criteria.fullCoverage.passed).toBe(expected);
  });

  it.each([
    ['criticalAtMaximum', { critical: 1, high: 0 }, []],
    ['criticalAboveMaximum', { critical: 2, high: 0 }, ['criticalDefects']],
    ['highAtMaximum', { critical: 0, high: 2 }, []],
    ['highAboveMaximum', { critical: 0, high: 3 }, ['highDefects']],
  ])('defects_%s_failsExpectedCriteria', (_name, activeDefects, failed) => {
    const result = evaluate({ activeDefects }, { maxActiveCriticalDefects: 1, maxActiveHighDefects: 2 });

    expect(result.metrics.failedCriteria).toEqual(failed);
  });
});

describe('evaluateGate critical risks', () => {
  it.each<[string, Partial<GateRisk>, boolean]>([
    ['openWithoutPassingTest_blocks', {}, false],
    ['openWithPassingTest_passes', { hasPassingTest: true }, true],
    ['openWithResidualTargetOnly_blocks', { residualProbability: 1, residualImpact: 1 }, false],
    ['closed_passes', { status: 'CLOSED' }, true],
    ['accepted_passes', { status: 'ACCEPTED' }, true],
    ['mitigatedResidual11_passes', { status: 'MITIGATED', residualProbability: 1, residualImpact: 11 }, true],
    ['mitigatedResidual12_blocks', { status: 'MITIGATED', residualProbability: 3, residualImpact: 4 }, false],
    ['mitigatedResidual20_blocks', { status: 'MITIGATED', residualProbability: 4, residualImpact: 5 }, false],
    ['mitigatedResidual12ButTested_passes', { status: 'MITIGATED', residualProbability: 3, residualImpact: 4, hasPassingTest: true }, true],
    ['mitigatedWithoutResidualScore_blocks', { status: 'MITIGATED' }, false],
    ['mitigatedStillCriticalButTested_passes', { status: 'MITIGATED', hasPassingTest: true }, true],
    ['lowProbabilityHighImpact_blocks', { level: 'LOW', impact: 4, riskScore: 4 }, false],
    ['mediumRisk_isIgnored', { level: 'MEDIUM', impact: 3, riskScore: 9 }, true],
  ])('criticalRisks_%s', (_name, overrides, expected) => {
    expect(evaluate({ risks: [risk(overrides)] }).criteria.criticalRisks.passed).toBe(expected);
  });

  it('criticalRisks_mitigatedWithHighResidual_reasonNamesOnlyThatRisk', () => {
    const mitigated = risk({ title: 'Weak fix', status: 'MITIGATED', residualProbability: 3, residualImpact: 4 });

    const [withMitigated] = evaluate({ risks: [risk(), mitigated] }).blockingReasons;
    const [openOnly] = evaluate({ risks: [risk()] }).blockingReasons;

    expect(withMitigated).toContain('Marked as mitigated, but the residual risk is still high (12 or more): "Weak fix".');
    expect(openOnly).not.toContain('residual');
  });

  it('criticalRisks_notRequired_reportsButDoesNotBlock', () => {
    const result = evaluate({ risks: [risk()] }, { requireCriticalRiskCoverage: false });

    expect(result.status).toBe('GO');
    expect(result.metrics).toMatchObject({ criticalRisksCovered: false, unhandledCriticalRisks: 1 });
  });

  it('criticalRisks_manyUnhandled_namesThreeAndCountsTheRest', () => {
    const risks = ['A', 'B', 'C', 'D', 'E'].map((title) => risk({ title }));

    expect(evaluate({ risks }).blockingReasons[0]).toContain('5 critical risk(s)');
    expect(evaluate({ risks }).blockingReasons[0]).toContain('"A", "B", "C" and 2 more');
  });
});

describe('evaluateGate evidence', () => {
  it('passRate_severalCycles_isTotalledAndNamesCycles', () => {
    const latestResults = [
      { cycleId: 'CYC-2', name: 'Retest', executed: 1, passed: 1 },
      { cycleId: 'CYC-1', name: 'Regression', executed: 3, passed: 1 },
    ];

    const { metrics, warnings } = evaluate({ latestResults, totalTestCases: 6 });

    expect(metrics).toMatchObject({ overallPassRate: 50, executedTestCases: 4, passedTestCases: 2, cycles: latestResults, totalCycles: 2 });
    expect(warnings[0]).toContain('2 of 6 test cases have no recorded result');
  });

  it('cycles_moreThanLimit_listIsCappedAndCountIsNot', () => {
    const latestResults = Array.from({ length: 25 }, (_, i) => ({ cycleId: `CYC-${i}`, name: 'c', executed: 1, passed: 1 }));

    const { metrics } = evaluate({ latestResults, totalTestCases: 25 });

    expect([metrics.cycles.length, metrics.totalCycles, metrics.executedTestCases]).toEqual([20, 25, 25]);
  });
});

describe('compareEvaluations', () => {
  const saved = (id: string, snapshot: Partial<GateSnapshot>, config: Partial<GateConfig>): ComparedEvaluation => {
    const { status, metrics } = evaluate(snapshot, config);
    return { id, releaseName: id, status, metrics, createdAt: new Date(0), config: { ...DEFAULT_CONFIG, ...config } };
  };

  it('compareEvaluations_failureResolvedAndNewOne_listsBoth', () => {
    const previous = saved('1.0', { ...results(1, 2) }, { minPassRate: 90 });
    const current = saved('1.1', { ...results(2, 2), activeDefects: { critical: 1, high: 0 } }, { minPassRate: 90 });

    const comparison = compareEvaluations(current, previous);

    expect(comparison).toMatchObject({ statusChanged: false, resolved: ['passRate'], newlyFailing: ['criticalDefects'], config: [] });
    expect(comparison.metrics).toContainEqual({ metric: 'overallPassRate', from: 50, to: 100 });
  });

  it('compareEvaluations_thresholdLowered_showsConfigChange', () => {
    const previous = saved('1.0', results(1, 2), { minPassRate: 90 });
    const current = saved('1.1', results(1, 2), { minPassRate: 50 });

    const comparison = compareEvaluations(current, previous);

    expect(comparison).toMatchObject({ statusChanged: true, config: [{ field: 'minPassRate', from: 90, to: 50 }] });
  });
});

describe('gateMessage', () => {
  const verdict = { status: 'NO_GO' as const, blockingReasons: ['Risk "<!channel>" & more'], warnings: [] };

  it('gateMessage_userTextWithMarkup_isEscapedEverywhere', () => {
    const message = JSON.stringify(gateMessage('<!here>', '<@U123>', verdict));

    expect(message).not.toMatch(/<[!@]/);
    expect(message).toContain('&lt;!channel&gt;');
    expect(message).toContain('&amp; more');
  });

  it('gateMessage_longInput_staysWithinSlackLimit', () => {
    const blockingReasons = Array.from({ length: 50 }, () => '<'.repeat(200));

    const { blocks } = gateMessage('&'.repeat(500), '>'.repeat(500), { ...verdict, blockingReasons });

    expect(blocks[1].text.text.length).toBeLessThanOrEqual(3000);
    expect(blocks[1].text.text.replace(/&(lt|gt|amp);/g, '')).not.toContain('&');
  });
});

describe('quality gate validation', () => {
  it('configSchema_newThresholdsOmitted_leavesThemOut', () => {
    const parsed = upsertQualityGateConfigSchema.parse({});

    expect(parsed).not.toHaveProperty('minPassRate');
    expect(parsed).not.toHaveProperty('minRequirementCoverage');
  });

  it.each([[{ minPassRate: 0 }, true], [{ minPassRate: 100 }, true], [{ minPassRate: 101 }, false], [{ minRequirementCoverage: -1 }, false], [{ minPassRate: 99.5 }, false]])(
    'configSchema_%j_validIs%s',
    (input, expected) => {
      expect(upsertQualityGateConfigSchema.safeParse(input).success).toBe(expected);
    },
  );

  it.each([[undefined, true], [{ releaseName: '1.0' }, true], [{ releaseName: ' ' }, false], [{ releaseName: 'x'.repeat(101) }, false]])(
    'createEvaluationSchema_%j_validIs%s',
    (input, expected) => {
      expect(createEvaluationSchema.safeParse(input).success).toBe(expected);
    },
  );
});
