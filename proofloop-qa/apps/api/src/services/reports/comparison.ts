import type { DefectFlow } from './defects';
import type { TotalsBySource } from './execution';
import type { MetricKey } from './definitions';

export interface ComparedMetric {
  key: 'passRate' | 'manualResults' | 'automatedPassRate' | 'defectsOpened' | 'defectsClosed';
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

/** Only metrics with a recorded date can be compared; the current state (coverage, open defects) has no history. */
export function buildComparison(current: TotalsBySource, previous: TotalsBySource, flow: DefectFlow): ComparedMetric[] {
  const metric = (key: ComparedMetric['key'], name: string, definition: MetricKey, unit: ComparedMetric['unit'], now: number | null, before: number | null) => ({
    key, name, definition, unit, current: now, previous: before, change: difference(now, before),
  });
  return [
    metric('passRate', 'Pass rate of manual results', 'passRate', 'points', current.manual?.passRate ?? null, previous.manual?.passRate ?? null),
    metric('manualResults', 'Manual results recorded', 'passRate', 'count', current.manual?.total ?? null, previous.manual?.total ?? null),
    metric('automatedPassRate', 'Pass rate of automated tests', 'automatedTests', 'points', current.automation?.passRate ?? null, previous.automation?.passRate ?? null),
    metric('defectsOpened', 'Defects opened', 'defectsOpened', 'count', flow.opened, flow.previousOpened),
    metric('defectsClosed', 'Defects closed', 'defectsClosed', 'count', flow.closed, flow.previousClosed),
  ];
}
