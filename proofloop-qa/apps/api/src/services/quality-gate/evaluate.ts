import { currentScoreOf, type ScoredRisk } from '../risks/scoring';

/** Thresholds of the gate. The two minimums are percentages; 0 = not enforced. */
export interface GateConfig {
  requireFullCoverage: boolean;
  requireCriticalRiskCoverage: boolean;
  maxActiveCriticalDefects: number;
  maxActiveHighDefects: number;
  minPassRate: number;
  minRequirementCoverage: number;
}

export interface GateRisk extends ScoredRisk {
  title: string;
  level: string;
  impact: number;
  /** A linked test case exists whose latest PASSED/FAILED result is PASSED. */
  hasPassingTest: boolean;
}

/** Latest results that belong to one test cycle, see `latestResults` below. */
export interface CycleResults {
  cycleId: string;
  name: string;
  executed: number;
  passed: number;
}

/** Everything the decision depends on. Loaded by snapshot.ts. */
export interface GateSnapshot {
  /** Covered: at least one test case and no active CRITICAL defect on any of them. */
  requirements: { total: number; covered: number };
  activeDefects: { critical: number; high: number };
  risks: GateRisk[];
  totalTestCases: number;
  /**
   * The most recent result of each test case across all test cycles, grouped by the cycle it was
   * recorded in, newest first. PENDING is not a result. BLOCKED and SKIPPED are results that did
   * not pass. Older results of the same test case do not count: a fixed failure must not lower the
   * pass rate forever, and an old pass must not hide a new failure.
   */
  latestResults: CycleResults[];
}

export const CRITERIA = ['fullCoverage', 'criticalRisks', 'criticalDefects', 'highDefects', 'passRate', 'requirementCoverage'] as const;
export type CriterionKey = (typeof CRITERIA)[number];

export interface GateCriterion {
  /** False: shown for information, cannot block. */
  required: boolean;
  passed: boolean;
  current: string | number;
  maxAllowed?: number;
  minimum?: number;
}

const MAX_LISTED_CYCLES = 20;
const MAX_NAMED_RISKS = 3;
/** From this score on a risk is release-critical, and a mitigation has not reduced it enough. */
const CRITICAL_RISK_SCORE = 12;
const NO_DATA = 'No data';

/** Rounded down, so that 100 always means "all" and a rate never reaches a minimum by rounding. */
const rate = (part: number, total: number): number | null => (total === 0 ? null : Math.floor((part * 100) / total));

/** Risks a release decision has to look at. Impact counts on its own: rare but severe is still severe. */
const isReleaseCritical = (risk: GateRisk) =>
  risk.level === 'CRITICAL' || risk.level === 'HIGH' || risk.impact >= 4 || risk.riskScore >= CRITICAL_RISK_SCORE;

const isMitigationTooWeak = (risk: GateRisk) => risk.status === 'MITIGATED' && currentScoreOf(risk) >= CRITICAL_RISK_SCORE;

/**
 * CLOSED and ACCEPTED are decisions somebody took. MITIGATED counts only when the residual score
 * is no longer critical. Every other risk needs proof: a linked test case that passes today.
 */
function isRiskHandled(risk: GateRisk): boolean {
  if (risk.status === 'CLOSED' || risk.status === 'ACCEPTED') return true;
  if (risk.status === 'MITIGATED' && !isMitigationTooWeak(risk)) return true;
  return risk.hasPassingTest;
}

function measure(snapshot: GateSnapshot) {
  const { requirements, activeDefects, latestResults } = snapshot;
  const criticalRisks = snapshot.risks.filter(isReleaseCritical);
  const unhandledRisks = criticalRisks.filter((risk) => !isRiskHandled(risk));
  const executed = latestResults.reduce((sum, cycle) => sum + cycle.executed, 0);
  const passed = latestResults.reduce((sum, cycle) => sum + cycle.passed, 0);
  return {
    unhandledRisks,
    metrics: {
      requirementCoverageRate: rate(requirements.covered, requirements.total),
      totalRequirements: requirements.total,
      coveredRequirements: requirements.covered,
      activeCriticalDefects: activeDefects.critical,
      activeHighDefects: activeDefects.high,
      criticalRisksCovered: unhandledRisks.length === 0,
      totalCriticalRisks: criticalRisks.length,
      unhandledCriticalRisks: unhandledRisks.length,
      overallPassRate: rate(passed, executed),
      totalTestCases: snapshot.totalTestCases,
      executedTestCases: executed,
      passedTestCases: passed,
      /** Cycles the pass rate is based on, newest first; the list is capped, the count is not. */
      cycles: latestResults.slice(0, MAX_LISTED_CYCLES),
      totalCycles: latestResults.length,
    },
  };
}

type Measured = ReturnType<typeof measure>;

function minimumCriterion(current: number | null, minimum: number, counts: string): GateCriterion {
  return {
    required: minimum > 0,
    minimum,
    // Without data an enforced minimum is not met: unknown quality must not pass as good.
    passed: minimum === 0 || (current !== null && current >= minimum),
    current: current === null ? NO_DATA : `${current}% (${counts})`,
  };
}

const maximumCriterion = (current: number, maxAllowed: number): GateCriterion => ({
  required: true,
  maxAllowed,
  passed: current <= maxAllowed,
  current,
});

function judge({ metrics }: Measured, config: GateConfig): Record<CriterionKey, GateCriterion> {
  const { totalRequirements, coveredRequirements, requirementCoverageRate, totalCriticalRisks, unhandledCriticalRisks } = metrics;
  const isFullyCovered = totalRequirements > 0 && coveredRequirements >= totalRequirements;
  return {
    fullCoverage: {
      required: config.requireFullCoverage,
      passed: !config.requireFullCoverage || isFullyCovered,
      current: totalRequirements === 0 ? NO_DATA : `${coveredRequirements}/${totalRequirements} (${requirementCoverageRate}%)`,
    },
    criticalRisks: {
      required: config.requireCriticalRiskCoverage,
      passed: !config.requireCriticalRiskCoverage || unhandledCriticalRisks === 0,
      current: totalCriticalRisks === 0 ? 'None identified' : `${totalCriticalRisks - unhandledCriticalRisks}/${totalCriticalRisks} handled`,
    },
    criticalDefects: maximumCriterion(metrics.activeCriticalDefects, config.maxActiveCriticalDefects),
    highDefects: maximumCriterion(metrics.activeHighDefects, config.maxActiveHighDefects),
    passRate: minimumCriterion(metrics.overallPassRate, config.minPassRate, `${metrics.passedTestCases}/${metrics.executedTestCases}`),
    requirementCoverage: minimumCriterion(requirementCoverageRate, config.minRequirementCoverage, `${coveredRequirements}/${totalRequirements}`),
  };
}

function nameRisks(risks: GateRisk[]): string {
  const named = risks.slice(0, MAX_NAMED_RISKS).map((risk) => `"${risk.title}"`);
  const rest = risks.length - named.length;
  return named.join(', ') + (rest > 0 ? ` and ${rest} more` : '');
}

function explainRisks(unhandled: GateRisk[]): string {
  const reason = `${unhandled.length} critical risk(s) are neither resolved nor covered by a passing test case: ${nameRisks(unhandled)}.`;
  const weak = unhandled.filter(isMitigationTooWeak);
  if (weak.length === 0) return reason;
  return `${reason} Marked as mitigated, but the residual risk is still high (${CRITICAL_RISK_SCORE} or more): ${nameRisks(weak)}.`;
}

function explain(key: CriterionKey, { metrics, unhandledRisks }: Measured, config: GateConfig): string {
  const { totalRequirements, coveredRequirements, requirementCoverageRate, overallPassRate } = metrics;
  switch (key) {
    case 'fullCoverage':
      return totalRequirements === 0
        ? 'Full requirement coverage is required, but the project has no requirements.'
        : `Full requirement coverage required: ${coveredRequirements}/${totalRequirements} requirements covered (${requirementCoverageRate}%).`;
    case 'criticalRisks':
      return explainRisks(unhandledRisks);
    case 'criticalDefects':
      return `${metrics.activeCriticalDefects} active CRITICAL defect(s) exceed allowed threshold of ${config.maxActiveCriticalDefects}.`;
    case 'highDefects':
      return `${metrics.activeHighDefects} active HIGH defect(s) exceed allowed threshold of ${config.maxActiveHighDefects}.`;
    case 'passRate':
      return overallPassRate === null
        ? `A pass rate of at least ${config.minPassRate}% is required, but no test case has a recorded result.`
        : `Pass rate ${overallPassRate}% is below the required ${config.minPassRate}%.`;
    case 'requirementCoverage':
      return requirementCoverageRate === null
        ? `Requirement coverage of at least ${config.minRequirementCoverage}% is required, but the project has no requirements.`
        : `Requirement coverage ${requirementCoverageRate}% is below the required ${config.minRequirementCoverage}%.`;
  }
}

function warn({ metrics }: Measured): string[] {
  const { executedTestCases, totalTestCases, totalRequirements } = metrics;
  const warnings: string[] = [];
  if (executedTestCases === 0) {
    warnings.push('No evidence: no test case has a recorded result, so this verdict does not prove quality.');
  } else if (executedTestCases < totalTestCases) {
    warnings.push(`${totalTestCases - executedTestCases} of ${totalTestCases} test cases have no recorded result and are not part of the pass rate.`);
  }
  if (totalRequirements === 0) warnings.push('The project has no requirements, so requirement coverage cannot be measured.');
  return warnings;
}

/** The release decision. Pure: the same snapshot and thresholds always give the same verdict. */
export function evaluateGate(snapshot: GateSnapshot, config: GateConfig) {
  const measured = measure(snapshot);
  const criteria = judge(measured, config);
  const failedCriteria = CRITERIA.filter((key) => !criteria[key].passed);
  const isReleaseReady = failedCriteria.length === 0;
  return {
    isReleaseReady,
    status: isReleaseReady ? ('GO' as const) : ('NO_GO' as const),
    /** False: nothing was executed, a GO only means that nothing speaks against the release. */
    hasEvidence: measured.metrics.executedTestCases > 0,
    blockingReasons: failedCriteria.map((key) => explain(key, measured, config)),
    warnings: warn(measured),
    criteria,
    metrics: { ...measured.metrics, failedCriteria },
  };
}

export type GateResult = ReturnType<typeof evaluateGate>;
