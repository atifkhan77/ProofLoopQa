import { api } from '../api-client';

export type GateStatus = 'GO' | 'NO_GO';

export type CriterionKey = 'fullCoverage' | 'criticalRisks' | 'criticalDefects' | 'highDefects' | 'passRate' | 'requirementCoverage';

/** Minimums are percentages; 0 = not enforced. */
export interface GateThresholds {
  requireFullCoverage: boolean;
  requireCriticalRiskCoverage: boolean;
  maxActiveCriticalDefects: number;
  maxActiveHighDefects: number;
  minPassRate: number;
  minRequirementCoverage: number;
}

export interface QualityGateConfig extends GateThresholds {
  id?: string;
  projectId: string;
}

export interface QualityGateCriteriaItem {
  /** False: informational, cannot block. */
  required: boolean;
  passed: boolean;
  current: string | number;
  maxAllowed?: number;
  minimum?: number;
}

export interface GateMetrics {
  /** Null: nothing to measure. */
  requirementCoverageRate: number | null;
  totalRequirements: number;
  coveredRequirements: number;
  activeCriticalDefects: number;
  activeHighDefects: number;
  criticalRisksCovered: boolean;
  totalCriticalRisks: number;
  unhandledCriticalRisks: number;
  /** From the latest result of each test case. Null: nothing was executed. */
  overallPassRate: number | null;
  totalTestCases: number;
  executedTestCases: number;
  passedTestCases: number;
  /** Capped by the API; `totalCycles` is the full count. */
  cycles: Array<{ cycleId: string; name: string; executed: number; passed: number }>;
  totalCycles: number;
  failedCriteria: CriterionKey[];
}

export interface GateNotification {
  sent: boolean;
  error: string | null;
}

export interface QualityGateEvaluation {
  isReleaseReady: boolean;
  status: GateStatus;
  hasEvidence: boolean;
  blockingReasons: string[];
  warnings: string[];
  criteria: Record<CriterionKey, QualityGateCriteriaItem>;
  metrics: GateMetrics;
  config: QualityGateConfig;
}

export interface SavedEvaluation {
  id: string;
  projectId: string;
  releaseName: string | null;
  status: GateStatus;
  blockingReasons: string[];
  warnings: string[];
  metrics: GateMetrics;
  config: GateThresholds;
  evaluatedBy: { id: string; firstName: string; lastName: string } | null;
  createdAt: string;
}

export interface EvaluationComparison {
  previous: { id: string; releaseName: string | null; status: GateStatus; createdAt: string };
  statusChanged: boolean;
  newlyFailing: CriterionKey[];
  resolved: CriterionKey[];
  metrics: Array<{ metric: string; from: number | null; to: number | null }>;
  config: Array<{ field: keyof GateThresholds; from: number | boolean; to: number | boolean }>;
}

/** `comparison` is null for the first saved evaluation of a project. */
export type EvaluationDetail = SavedEvaluation & { comparison: EvaluationComparison | null };

const gatePath = (projectId: string) => `/projects/${encodeURIComponent(projectId)}/quality-gate`;

/** Absolute, because a pipeline calls it from another machine. */
export const getVerdictUrl = (projectId: string): string => {
  const base = new URL(api.defaults.baseURL ?? '/api', window.location.origin).toString().replace(/\/$/, '');
  return `${base}${gatePath(projectId)}/verdict`;
};

/** Evaluates without saving. */
export const getQualityGateEvaluation = async (projectId: string): Promise<QualityGateEvaluation> => {
  const res = await api.get<QualityGateEvaluation>(`${gatePath(projectId)}/evaluate`);
  return res.data;
};

export const updateQualityGateConfig = async (projectId: string, data: GateThresholds): Promise<QualityGateConfig> => {
  const res = await api.put<QualityGateConfig>(`${gatePath(projectId)}/config`, data);
  return res.data;
};

export const saveEvaluation = async (
  projectId: string,
  data: { releaseName?: string; notify: boolean },
): Promise<EvaluationDetail & { notification?: GateNotification }> => {
  const res = await api.post<EvaluationDetail & { notification?: GateNotification }>(`${gatePath(projectId)}/evaluations`, data);
  return res.data;
};

export const listEvaluations = async (
  projectId: string,
  page: { limit: number; offset: number },
): Promise<{ items: SavedEvaluation[]; total: number }> => {
  const res = await api.get<SavedEvaluation[]>(`${gatePath(projectId)}/evaluations`, { params: page });
  return { items: res.data, total: Number(res.headers['x-total-count']) };
};

export const getSavedEvaluation = async (projectId: string, evaluationId: string): Promise<EvaluationDetail> => {
  const res = await api.get<EvaluationDetail>(`${gatePath(projectId)}/evaluations/${encodeURIComponent(evaluationId)}`);
  return res.data;
};
