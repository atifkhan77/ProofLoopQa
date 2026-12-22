import axios from 'axios';
import { api } from '../api-client';
import type { ExecutionStatus } from './automation';

// Mirrors apps/api/src/services/evidence/{evidence.service,view}.ts and evidence.validation.ts.

/** 'log' and 'har' occur only in old entries without a stored file. */
export type ArtifactType = 'screenshot' | 'video' | 'trace' | 'archive' | 'text' | 'log' | 'har' | 'other';

export interface EvidenceArtifact {
  id: string;
  name: string;
  type: ArtifactType;
  /** null = there is no file to load. */
  url: string | null;
  sizeBytes: number | null;
  contentType: string | null;
  sha256: string | null;
  testTitle: string | null;
  fileName: string | null;
  available: boolean;
  unavailableReason: 'NOT_STORED' | 'EXPIRED' | null;
  /** The signed-in user's role may not download it. */
  restricted: boolean;
}

interface RunEvidence {
  runId: string;
  status: ExecutionStatus;
  trigger: string;
  projectId: string;
  automationProjectId: string;
  /** Name of the automation project (suite). */
  projectName: string;
  environmentName: string;
  passedCount: number;
  failedCount: number;
  skippedCount: number;
  rootCauseHypothesis: string | null;
  artifacts: EvidenceArtifact[];
  /** The first files that were not stored, with a reason code. */
  skippedArtifacts: Array<{ name: string; reason: string }>;
  skippedArtifactCount: number;
  /** Secret variables reached the tests. null = unknown. */
  secretsInRun: boolean | null;
  artifactsRemovedAt: string | null;
  createdAt: string;
}

export interface ExecutionEvidenceItem extends RunEvidence {
  id: string;
}

export interface ExecutionEvidenceDetail extends RunEvidence {
  executionId: string;
  startTime: string | null;
  endTime: string | null;
  /** Console output with secret values masked. */
  logs: string | null;
}

export interface EvidenceFilters {
  q?: string;
  status?: string;
  automationProjectId?: string;
  environmentId?: string;
  artifact?: string;
}

export interface EvidencePage {
  items: ExecutionEvidenceItem[];
  total: number;
}

const enc = encodeURIComponent;
const executionPath = (executionId: string) => `/automation/executions/${enc(executionId)}`;

export const getProjectEvidence = async (projectId: string, filters: EvidenceFilters, limit: number, offset: number): Promise<EvidencePage> => {
  const res = await api.get<ExecutionEvidenceItem[]>(`/projects/${enc(projectId)}/evidence`, { params: { ...filters, limit, offset } });
  return { items: res.data, total: Number(res.headers['x-total-count'] ?? res.data.length) };
};

export const getExecutionEvidence = async (executionId: string): Promise<ExecutionEvidenceDetail> =>
  (await api.get<ExecutionEvidenceDetail>(`${executionPath(executionId)}/evidence`)).data;

/** With responseType 'blob' error bodies are blobs too: restore the JSON that getApiErrorMessage() reads. */
async function withJsonBody(error: unknown): Promise<unknown> {
  if (!axios.isAxiosError(error) || !(error.response?.data instanceof Blob)) return error;
  try {
    error.response.data = JSON.parse(await error.response.data.text());
  } catch {
    error.response.data = undefined; // not JSON: the caller shows its own message
  }
  return error;
}

/** The API needs the bearer header, so <img src> and links cannot load a file directly. */
export const getArtifactBlob = async (executionId: string, artifactId: string, signal?: AbortSignal): Promise<Blob> => {
  try {
    return (await api.get<Blob>(`${executionPath(executionId)}/artifacts/${enc(artifactId)}`, { responseType: 'blob', signal })).data;
  } catch (error) {
    throw await withJsonBody(error);
  }
};
