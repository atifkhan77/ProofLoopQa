import type { ComparedMetric, ExecutionSource, RequirementReportItem, TotalsBySource } from '@/lib/api/reports';

export const NO_DATA = 'No data';
export const formatRate = (rate: number | null): string => (rate === null ? NO_DATA : `${rate}%`);

export const SOURCE_LABELS: Record<ExecutionSource, string> = {
  manual: 'Manual results recorded',
  automation: 'Automated tests',
  apiCollection: 'API collection runs',
  apiAdhoc: 'Single API requests',
};

export function formatMetric(value: number | null, unit: ComparedMetric['unit']): string {
  if (value === null) return NO_DATA;
  return unit === 'points' ? `${value}%` : String(value);
}

/** "+3", "−2 points", "No change"; the sign is written out so that it does not depend on colour. */
export function formatChange({ change, unit }: Pick<ComparedMetric, 'change' | 'unit'>): string {
  if (change === null) return 'Not comparable';
  if (change === 0) return 'No change';
  const amount = `${change > 0 ? '+' : '−'}${Math.abs(change)}`;
  if (unit === 'count') return amount;
  return `${amount} ${Math.abs(change) === 1 ? 'point' : 'points'}`;
}

export const hasResults = (totals: TotalsBySource): boolean => Object.values(totals).some((source) => source !== null && source.total > 0);

export type RequirementState = 'NO_TESTS' | 'NOT_EXECUTED' | 'FAILING' | 'PASSING';

export const STATE_LABELS: Record<RequirementState, string> = {
  NO_TESTS: 'No tests',
  NOT_EXECUTED: 'Not executed',
  FAILING: 'Failing',
  PASSING: 'Passing',
};

export function requirementState(row: Pick<RequirementReportItem, 'testCaseCount' | 'isExecuted' | 'isPassing'>): RequirementState {
  if (row.testCaseCount === 0) return 'NO_TESTS';
  if (!row.isExecuted) return 'NOT_EXECUTED';
  return row.isPassing ? 'PASSING' : 'FAILING';
}

/** BLOCKED overlaps the states: a critical defect can be open on a requirement in any of them. */
export type RequirementFilter = 'ALL' | RequirementState | 'BLOCKED';

export function filterRequirements<T extends RequirementReportItem>(rows: readonly T[], filter: RequirementFilter, search: string): T[] {
  const text = search.trim().toLowerCase();
  return rows.filter((row) => {
    if (filter === 'BLOCKED' ? row.criticalBugsCount === 0 : filter !== 'ALL' && requirementState(row) !== filter) return false;
    return [row.reqId, row.title, row.moduleName].some((value) => value.toLowerCase().includes(text));
  });
}
