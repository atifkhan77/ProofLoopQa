import { api } from '../api-client';
import type { ExecutionStatus, ExecutionTestResult, ExecutionTrigger } from './automation';

// Mirrors apps/api/src/services/root-cause/types.ts, clusters.ts and comparison.ts.

export type FailureCategory =
  | 'ASSERTION_MISMATCH'
  | 'LOCATOR_NOT_FOUND'
  | 'STRICT_MODE_VIOLATION'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'DNS_TLS'
  | 'HTTP_CLIENT_ERROR'
  | 'HTTP_SERVER_ERROR'
  | 'AUTHENTICATION'
  | 'SCRIPT_ERROR'
  | 'DEPENDENCY'
  | 'BROWSER_CRASH'
  | 'OUT_OF_MEMORY'
  | 'INFRASTRUCTURE'
  | 'UNKNOWN';
export type Confidence = 'LOW' | 'MEDIUM' | 'HIGH';
export type EvidenceSource = 'TEST_ERROR' | 'RUNNER' | 'LOG' | 'DEFECT';

export interface AnalysedFailure {
  /** null: the run failed as a whole, not in one test. */
  title: string | null;
  file: string | null;
  category: FailureCategory;
  confidence: Confidence;
  signature: string;
  evidence: { source: EvidenceSource; excerpt: string } | null;
}

export interface RootCauseAnalysis {
  hypothesis: string;
  likelyCulprit: string;
  severityAssessment: string;
  suggestedRemediation: string;
  category: FailureCategory;
  confidence: Confidence;
  confidenceReason: string;
  source: 'RULE_BASED' | 'AI';
  model: string | null;
  /** At most 10 of `failureCount`. */
  failures: AnalysedFailure[];
  failureCount: number;
  categories: { category: FailureCategory; count: number }[];
  missing: string[];
  analysedAt: string;
}

export interface RootCauseResponse {
  hypothesis: string;
  /** null: stored by an older version that kept only the text. */
  analysis: RootCauseAnalysis | null;
  cached: boolean;
  /** Why AI was asked for but not used. */
  warning: string | null;
}

export interface FailedRun {
  id: string;
  runId: string;
  status: ExecutionStatus;
  trigger: ExecutionTrigger;
  passedCount: number;
  failedCount: number;
  createdAt: string;
  rootCauseHypothesis: string | null;
  automationProject: { id: string; name: string };
  projectEnvironment: { name: string } | null;
}

export interface FailureCluster {
  signature: string;
  category: FailureCategory;
  confidence: Confidence;
  pattern: string;
  excerpt: string | null;
  occurrences: number;
  runCount: number;
  testCount: number;
  firstSeen: string;
  lastSeen: string;
  /** null: seen in one run only. */
  behaviour: 'CONSISTENT' | 'FLAKY' | null;
  passedSince: number;
  /** Newest first, at most 10. */
  runs: { executionId: string; runId: string; automationProjectId: string; automationProjectName: string; createdAt: string; hasAnalysis: boolean }[];
  /** At most 10. */
  tests: { title: string; file: string | null }[];
}

export interface FailureClusters {
  analysedRuns: number;
  failedRuns: number;
  totalClusters: number;
  clusters: FailureCluster[];
}

export interface RunComparison {
  baseline: { executionId: string; runId: string; createdAt: string } | null;
  newFailures: { title: string; file: string; project: string; previousStatus: ExecutionTestResult['status'] | null }[];
  newFailureCount: number;
  notRunCount: number | null;
  duration: { currentMs: number | null; baselineMs: number | null; changePercent: number | null };
  environment: { changed: boolean; current: string | null; baseline: string | null };
}

export type TargetKind = 'defect' | 'run';

const enc = encodeURIComponent;
const urlOf = (kind: TargetKind, id: string) => (kind === 'defect' ? `/defects/${enc(id)}/root-cause` : `/automation/executions/${enc(id)}/root-cause`);
const AI_TIMEOUT_MS = 60_000;

/** The stored analysis. Call it only for targets that have one: otherwise the API creates it. */
export const getRootCause = async (kind: TargetKind, id: string): Promise<RootCauseResponse> => {
  const res = await api.get<RootCauseResponse>(urlOf(kind, id));
  return res.data;
};

/** Analyses (again) and replaces the stored result. */
export const analyseRootCause = async (kind: TargetKind, id: string, useAi: boolean): Promise<RootCauseResponse> => {
  const res = await api.post<RootCauseResponse>(urlOf(kind, id), { useAi }, { timeout: AI_TIMEOUT_MS });
  return res.data;
};

export const getRunComparison = async (executionId: string): Promise<RunComparison> => {
  const res = await api.get<RunComparison>(`${urlOf('run', executionId)}/comparison`);
  return res.data;
};

export const getFailedRuns = async (projectId: string, limit: number, offset: number): Promise<{ items: FailedRun[]; total: number }> => {
  const res = await api.get<FailedRun[]>(`/projects/${enc(projectId)}/root-cause/failed-runs`, { params: { limit, offset } });
  return { items: res.data, total: Number(res.headers['x-total-count'] ?? res.data.length) };
};

/** Failure clusters over the newest `runs` finished runs. */
export const getFailureClusters = async (projectId: string, runs: number): Promise<FailureClusters> => {
  const res = await api.get<FailureClusters>(`/projects/${enc(projectId)}/root-cause/clusters`, { params: { runs } });
  return res.data;
};
