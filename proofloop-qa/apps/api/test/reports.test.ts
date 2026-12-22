import { describe, expect, it } from 'vitest';
import { evaluateGate } from '../src/services/quality-gate/evaluate';
import { buildAutomation } from '../src/services/reports/automation';
import { buildComparison } from '../src/services/reports/comparison';
import { buildCoverage, type CoverageCounts, type RequirementRow } from '../src/services/reports/coverage';
import { buildDefects, type ActiveDefectRow, type DefectFlow } from '../src/services/reports/defects';
import { buildExecution, manualTimeline, overallPassRate, planBuckets, totalsBySource, type ExecutionRow, type Source } from '../src/services/reports/execution';
import { percent } from '../src/utils/percent';
import { buildRisks } from '../src/services/reports/risks';
import type { AnalysedRisk } from '../src/services/risks/summary';

const results = (source: Source, day: number, counts: Partial<ExecutionRow> = {}): ExecutionRow => ({
  source, day, passed: 0, failed: 0, blocked: 0, skipped: 0, passedRuns: 0, failedRuns: 0, ...counts,
});
const flow = (overrides: Partial<DefectFlow> = {}): DefectFlow => ({
  total: 0, opened: 0, closed: 0, previousOpened: 0, previousClosed: 0, closedWithoutDate: 0, ...overrides,
});

describe('percent', () => {
  it('percent_nothingToMeasure_isNullNotZero', () => expect(percent(0, 0)).toBeNull());
  it('percent_almostAll_isRoundedDownBelow100', () => expect(percent(999, 1000)).toBe(99));
  it('percent_29Of100_isNotLostToFloatingPoint', () => expect(percent(29, 100)).toBe(29));
  it('percent_noneOfSome_isZero', () => expect(percent(0, 3)).toBe(0));
});

describe('execution', () => {
  it('totalsBySource_failingAutomationRun_doesNotChangeManualPassRate', () => {
    const rows = [results('manual', 0, { passed: 2 }), results('automation', 0, { failed: 50, failedRuns: 1 }), results('apiAdhoc', 0, { failed: 9 })];

    const totals = totalsBySource(rows, false);

    expect(totals.manual?.passRate).toBe(100);
    expect(totals.automation).toMatchObject({ total: 50, passRate: 0, runs: { passed: 0, failed: 1 } });
    expect(totals.apiAdhoc?.total).toBe(9);
    expect(totals.apiCollection).toMatchObject({ total: 0, passRate: null });
  });

  it('totalsBySource_blockedAndSkipped_countInTotalAndLowerPassRate', () => {
    const { manual } = totalsBySource([results('manual', 0, { passed: 1, blocked: 1, skipped: 2 })], false);

    expect(manual).toMatchObject({ total: 4, blocked: 1, skipped: 2, passRate: 25 });
  });

  it('totalsBySource_filtered_marksProjectWideSourcesUnavailable', () => {
    const totals = totalsBySource([results('manual', 0, { passed: 1 })], true);

    expect(totals.manual?.total).toBe(1);
    expect([totals.automation, totals.apiCollection, totals.apiAdhoc]).toEqual([null, null, null]);
  });

  it('planBuckets_upTo92Days_usesDays', () => {
    const plan = planBuckets('2026-01-01', 92);

    expect(plan.granularity).toBe('day');
    expect(plan.buckets).toHaveLength(92);
  });

  it('planBuckets_longRange_usesMondayWeeksWithPartialEnds', () => {
    const { granularity, buckets, bucketOf } = planBuckets('2026-01-01', 93); // Thursday to 2026-04-03, Friday

    expect(granularity).toBe('week');
    expect(buckets[0]).toEqual({ from: '2026-01-01', to: '2026-01-04' });
    expect(buckets[1]).toEqual({ from: '2026-01-05', to: '2026-01-11' });
    expect(buckets.at(-1)).toEqual({ from: '2026-03-30', to: '2026-04-03' });
    expect([bucketOf(3), bucketOf(4), bucketOf(92)]).toEqual([0, 1, buckets.length - 1]);
  });

  it('buildExecution_emptyDay_hasNullRateAndKeepsBucket', () => {
    const { buckets } = buildExecution([results('manual', 1, { passed: 1, failed: 1 })], '2026-01-01', 3, false);

    expect(buckets.map((bucket) => bucket.sources.manual?.passRate)).toEqual([null, 50, null]);
  });

  it('manualTimeline_mixedSources_listsOnlyManualDaysInOrder', () => {
    const rows = [results('manual', 4, { blocked: 1 }), results('automation', 2, { passed: 5 }), results('manual', 0, { passed: 1 })];

    expect(manualTimeline(rows, '2026-01-30')).toEqual([
      { date: '2026-01-30', passed: 1, failed: 0, blocked: 0, skipped: 0, total: 1, passRate: 100 },
      { date: '2026-02-03', passed: 0, failed: 0, blocked: 1, skipped: 0, total: 1, passRate: 0 },
    ]);
  });
});

describe('buildCoverage', () => {
  const counts = (overrides: Partial<CoverageCounts> = {}): CoverageCounts => ({ total: 0, linked: 0, executed: 0, passing: 0, covered: 0, ...overrides });
  const requirement = (overrides: Partial<RequirementRow>): RequirementRow => ({
    id: 'r', reqId: 'REQ-1', title: 't', priority: 'HIGH', moduleName: 'm', testCaseCount: 1, executedCaseCount: 0, passedCaseCount: 0, criticalBugsCount: 0, ...overrides,
  });

  it('buildCoverage_counts_giveDistinctRates', () => {
    const coverage = buildCoverage(counts({ total: 8, linked: 6, covered: 5, executed: 4, passing: 2 }), []);

    expect([coverage.withTestCase.rate, coverage.coverageRate, coverage.executed.rate, coverage.passing.rate]).toEqual([75, 62, 50, 25]);
    expect(coverage).toMatchObject({ uncoveredNoTestCases: 2, blockedByCriticalBugs: 1 });
  });

  it('buildCoverage_rows_areFlaggedPerRequirement', () => {
    const rows = [requirement({ criticalBugsCount: 1 }), requirement({ testCaseCount: 2, executedCaseCount: 2, passedCaseCount: 1 }), requirement({ executedCaseCount: 1, passedCaseCount: 1 })];

    const flags = buildCoverage(counts({ total: 3 }), rows).requirements.map((r) => [r.isCovered, r.isExecuted, r.isPassing]);

    expect(flags).toEqual([[false, false, false], [true, true, false], [true, true, true]]);
  });

  it('buildCoverage_cutList_isReportedAndCountsStayComplete', () => {
    const coverage = buildCoverage(counts({ total: 3, covered: 3 }), [requirement({})]);

    expect(coverage).toMatchObject({ isTruncated: true, totalRequirements: 3, coverageRate: 100 });
  });

  it('buildCoverage_noRequirements_ratesAreNull', () => {
    const coverage = buildCoverage(counts(), []);

    expect([coverage.coverageRate, coverage.withTestCase.rate, coverage.executed.rate, coverage.passing.rate]).toEqual([null, null, null, null]);
    expect(coverage.isTruncated).toBe(false);
  });
});

describe('buildDefects', () => {
  const defect = (moduleId: string | null, severity: string, age: number, count = 1): ActiveDefectRow => ({ moduleId, severity, age, count });
  const payments = { id: 'pay', name: 'Payments', requirementCount: 4, testCaseCount: 6 };

  it('buildDefects_unassignedDefects_keepTheirSeverities', () => {
    const { modules } = buildDefects([defect(null, 'CRITICAL', 0), defect(null, 'LOW', 1, 2)], [payments], flow());

    expect(modules.at(-1)).toMatchObject({ id: 'unassigned', activeBugs: 3, criticalBugs: 1, highBugs: 0, mediumBugs: 0, lowBugs: 2 });
  });

  it('buildDefects_moduleTotals_addUpToActiveDefects', () => {
    const report = buildDefects([defect('pay', 'HIGH', 3, 2), defect(null, 'MEDIUM', 0)], [payments], flow());

    expect(report.totalActiveBugs).toBe(3);
    expect(report.modules.map((module) => module.activeBugs)).toEqual([2, 1]);
    expect(report.ageing.map((row) => [row.bucket, row.activeBugs])).toEqual([['0-7', 1], ['8-30', 0], ['31-90', 0], ['91+', 2]]);
  });

  it('buildDefects_density_isNullWithoutRequirements', () => {
    const { modules } = buildDefects([defect('pay', 'HIGH', 0, 3), defect('new', 'LOW', 0)], [payments, { ...payments, id: 'new', requirementCount: 0 }], flow());

    expect(modules.map((module) => module.density)).toEqual([0.75, null]);
  });
});

describe('buildAutomation', () => {
  it('buildAutomation_modulesAndUnlinkedCases_areReportedSeparately', () => {
    const report = buildAutomation(
      [{ moduleId: 'a', automationStatus: 'AUTOMATED', count: 1 }, { moduleId: 'a', automationStatus: 'IN_PROGRESS', count: 2 }, { moduleId: null, automationStatus: 'MANUAL', count: 1 }],
      [{ id: 'a', name: 'A' }, { id: 'empty', name: 'Empty' }],
    );

    expect(report).toMatchObject({ total: 4, automated: 1, inProgress: 2, manual: 1, rate: 25 });
    expect(report.modules.map(({ name, rate }) => [name, rate])).toEqual([['A', 33], ['Without requirement', 0]]);
  });

  it('buildAutomation_noTestCases_rateIsNull', () => expect(buildAutomation([], []).rate).toBeNull());
});

describe('buildComparison', () => {
  const figures = (passed: number, failed: number) => ({ latest: { passed, failed, blocked: 0, skipped: 0 }, sources: totalsBySource([], false) });
  const find = (key: string, ...args: Parameters<typeof buildComparison>) => buildComparison(...args).find((metric) => metric.key === key);

  it('buildComparison_lowerPassRate_isNegativeChange', () => {
    expect(find('passRate', figures(1, 1), figures(4, 1), flow())).toMatchObject({ unit: 'points', current: 50, previous: 80, change: -30 });
  });

  it('buildComparison_previousPeriodWithoutResults_changeIsNull', () => {
    expect(find('passRate', figures(1, 0), figures(0, 0), flow())).toMatchObject({ current: 100, previous: null, change: null });
  });

  it('buildComparison_defectFlow_comparesCounts', () => {
    expect(find('defectsOpened', figures(0, 0), figures(0, 0), flow({ opened: 5, previousOpened: 2 }))).toMatchObject({ change: 3 });
  });
});

describe('buildRisks', () => {
  const risk = (moduleId: string, status: string): AnalysedRisk => ({
    id: moduleId, title: 't', probability: 5, impact: 5, riskScore: 25, level: 'CRITICAL', status, residualProbability: 1, residualImpact: 5,
    requirement: { id: `r-${moduleId}`, reqId: 'REQ-1', title: 't', businessCriticality: 'HIGH', module: { id: moduleId, name: moduleId }, testCases: [] },
  });

  it('buildRisks_moduleFilter_countsOnlyThatModule', () => {
    const risks = buildRisks([risk('a', 'MITIGATED'), risk('b', 'OPEN')], 'a');

    expect(risks).toMatchObject({ activeRisks: 1, inherentTotal: 25, currentTotal: 5, withoutTestCase: 1, exposedRequirements: 1 });
  });

  it('buildRisks_noRisks_isEmpty', () => {
    expect(buildRisks([])).toMatchObject({ totalRisks: 0, activeRisks: 0, requirements: [] });
  });
});

describe('agreement with the release quality gate', () => {
  const config = { requireFullCoverage: false, requireCriticalRiskCoverage: false, maxActiveCriticalDefects: 0, maxActiveHighDefects: 0, minPassRate: 0, minRequirementCoverage: 0 };

  it('rates_everyShareUpTo200_equalTheGate', () => {
    for (let total = 0; total <= 200; total++) {
      for (let part = 0; part <= total; part++) {
        const { metrics } = evaluateGate(
          { requirements: { total, covered: part }, activeDefects: { critical: 0, high: 0 }, risks: [], totalTestCases: total, latestResults: [{ cycleId: 'C', name: 'C', executed: total, passed: part }] },
          config,
        );
        const coverage = buildCoverage({ total, covered: part, linked: part, executed: 0, passing: 0 }, []);
        if (coverage.coverageRate !== metrics.requirementCoverageRate || overallPassRate({ passed: part, failed: total - part, blocked: 0, skipped: 0 }) !== metrics.overallPassRate) {
          expect.fail(`${part} of ${total} differs`);
        }
      }
    }
  });
});
