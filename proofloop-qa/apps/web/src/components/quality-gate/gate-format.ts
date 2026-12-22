import type { CriterionKey, GateMetrics, GateStatus, GateThresholds } from '@/lib/api/quality-gate';

export const CRITERION_LABEL: Record<CriterionKey, string> = {
  fullCoverage: 'Full Coverage',
  criticalRisks: 'Critical Risks',
  criticalDefects: 'Critical Defects',
  highDefects: 'High Defects',
  passRate: 'Pass Rate',
  requirementCoverage: 'Requirement Coverage',
};

export const METRIC_LABEL: Record<string, string> = {
  overallPassRate: 'Pass rate',
  requirementCoverageRate: 'Requirement coverage',
  activeCriticalDefects: 'Active critical defects',
  activeHighDefects: 'Active high defects',
  unhandledCriticalRisks: 'Unhandled critical risks',
};

export const THRESHOLD_LABEL: Record<keyof GateThresholds, string> = {
  requireFullCoverage: 'Require 100% requirement coverage',
  requireCriticalRiskCoverage: 'Require critical risk mitigation',
  maxActiveCriticalDefects: 'Max active critical defects',
  maxActiveHighDefects: 'Max active high defects',
  minPassRate: 'Minimum pass rate (%)',
  minRequirementCoverage: 'Minimum requirement coverage (%)',
};

export const STATUS_TONE: Record<GateStatus, string> = {
  GO: 'border-green-500/30 bg-green-500/10 text-green-800 dark:text-green-400',
  NO_GO: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400',
};

export const formatStatus = (status: GateStatus) => (status === 'GO' ? 'GO' : 'NO-GO');

export const formatRate = (rate: number | null) => (rate === null ? 'No data' : `${rate}%`);

export const formatMetric = (metric: string, value: number | null) =>
  value === null || metric.endsWith('Rate') ? formatRate(value) : String(value);

export const formatThreshold = (value: number | boolean) => (typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value));

/** States what the pass rate was calculated from. */
export function describePassRateSource({ cycles, totalCycles, executedTestCases }: GateMetrics): string {
  if (totalCycles === 0) return 'No test case has a recorded result in any test cycle.';
  const names = cycles.map((cycle) => `${cycle.cycleId} ${cycle.name} (${cycle.passed}/${cycle.executed} passed)`).join(', ');
  const more = totalCycles > cycles.length ? ` and ${totalCycles - cycles.length} more` : '';
  return `Latest result of ${executedTestCases} executed test case(s), recorded in: ${names}${more}.`;
}
