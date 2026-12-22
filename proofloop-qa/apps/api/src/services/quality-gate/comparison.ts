import type { CriterionKey, GateConfig, GateResult } from './evaluate';

/** A saved evaluation as far as the comparison needs it. */
export interface ComparedEvaluation {
  id: string;
  releaseName: string | null;
  status: string;
  createdAt: Date;
  metrics: GateResult['metrics'];
  config: GateConfig;
}

const COMPARED_METRICS = [
  'overallPassRate',
  'requirementCoverageRate',
  'activeCriticalDefects',
  'activeHighDefects',
  'unhandledCriticalRisks',
] as const;

const without = (keys: CriterionKey[], removed: CriterionKey[]) => keys.filter((key) => !removed.includes(key));

/**
 * What changed since the previous saved evaluation. Changed thresholds are listed as well: a
 * verdict can turn to GO because the bar was lowered, not because quality improved.
 */
export function compareEvaluations(current: ComparedEvaluation, previous: ComparedEvaluation) {
  const fields = Object.keys(current.config) as Array<keyof GateConfig>;
  return {
    previous: { id: previous.id, releaseName: previous.releaseName, status: previous.status, createdAt: previous.createdAt },
    statusChanged: current.status !== previous.status,
    newlyFailing: without(current.metrics.failedCriteria, previous.metrics.failedCriteria),
    resolved: without(previous.metrics.failedCriteria, current.metrics.failedCriteria),
    metrics: COMPARED_METRICS.map((metric) => ({ metric, from: previous.metrics[metric], to: current.metrics[metric] })),
    config: fields
      .filter((field) => current.config[field] !== previous.config[field])
      .map((field) => ({ field, from: previous.config[field], to: current.config[field] })),
  };
}
