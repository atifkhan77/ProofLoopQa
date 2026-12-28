import type { DefectFlow } from './defects';
import { executedCases, overallPassRate, type LatestCounts, type TotalsBySource } from './execution';
import type { MetricKey } from './definitions';

export interface ComparedMetric {
  key: 'passRate' | 'executedTestCases' | 'manualResults' | 'automatedPassed' | 'defectsOpened' | 'defectsClosed';
  name: string;
  definition: MetricKey;
  /** 'points': the change is a difference of two percentages. */
  unit: 'points' | 'count';
  current: number | null;
  previous: number | null;
  change: number | null;
}

const difference = (current: number | null, previous: number | null) =>
  current === null || previous === null ? null : current - previous;

interface PeriodFigures {
  latest: LatestCounts;
  sources: TotalsBySource;
}

/** Only metrics with a recorded date can be compared; the current state (coverage, open defects) has no history. */
export function buildComparison(current: PeriodFigures, previous: PeriodFigures, flow: DefectFlow): ComparedMetric[] {
  const metric = (key: ComparedMetric['key'], name: string, definition: MetricKey, unit: ComparedMetric['unit'], now: number | null, before: number | null) => ({
    key, name, definition, unit, current: now, previous: before, change: difference(now, before),
  });
  return [
    metric('passRate', 'Pass rate', 'passRate', 'points', overallPassRate(current.latest), overallPassRate(previous.latest)),
    metric('executedTestCases', 'Test cases with a result', 'passRate', 'count', executedCases(current.latest), executedCases(previous.latest)),
    metric('manualResults', 'Manual results recorded', 'manualResults', 'count', current.sources.manual?.total ?? null, previous.sources.manual?.total ?? null),
    metric('automatedPassed', 'Automated tests passed', 'automatedTests', 'points', current.sources.automation?.passRate ?? null, previous.sources.automation?.passRate ?? null),
    metric('defectsOpened', 'Defects opened', 'defectsOpened', 'count', flow.opened, flow.previousOpened),
    metric('defectsClosed', 'Defects closed', 'defectsClosed', 'count', flow.closed, flow.previousClosed),
  ];
}
