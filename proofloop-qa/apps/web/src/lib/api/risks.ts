import { api } from '../api-client';

export type RiskLevel = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export type RiskStatus = 'OPEN' | 'MITIGATED' | 'ACCEPTED' | 'CLOSED';

/** Scores and levels are computed server-side. */
export interface Risk {
  id: string;
  title: string;
  description: string;
  probability: number;
  impact: number;
  riskScore: number;
  level: RiskLevel;
  status: RiskStatus;
  residualProbability: number | null;
  residualImpact: number | null;
  residualScore: number | null;
  residualLevel: RiskLevel | null;
  /** Score that applies today: residual once mitigated or accepted, 0 when closed. */
  currentScore: number;
  mitigation: string | null;
  requirementId: string;
  projectId: string;
  requirement: { reqId: string; title: string };
  module: { id: string; name: string };
  createdAt: string;
  updatedAt: string;
}

export interface CreateRiskData {
  title: string;
  description: string;
  probability: number;
  impact: number;
  mitigation?: string;
}

export type UpdateRiskData = Partial<
  Pick<Risk, 'title' | 'description' | 'probability' | 'impact' | 'mitigation' | 'status' | 'residualProbability' | 'residualImpact'>
>;

/** Query string values of GET /projects/:id/risks. `level` and `status` accept comma-separated lists. */
export interface RiskQuery {
  level?: string;
  status?: string;
  moduleId?: string;
  requirementId?: string;
  probability?: string;
  impact?: string;
  q?: string;
  sort?: string;
  order?: string;
}

export interface RiskHistoryEntry {
  id: string;
  action: string;
  details: { changes?: Record<string, { from: unknown; to: unknown }> } | null;
  createdAt: string;
  user: { id: string; firstName: string; lastName: string };
}

export interface HeatMapCell {
  probability: number;
  impact: number;
  level: RiskLevel;
  count: number;
}

export interface AttentionRisk {
  id: string;
  title: string;
  status: RiskStatus;
  currentScore: number;
  currentLevel: RiskLevel;
  requirement: { id: string; reqId: string; title: string };
  failedTestCases: Array<{ id: string; tcId: string; title: string }>;
}

/** `items` is capped by the API; `total` is the full count. */
export interface AttentionList {
  total: number;
  items: AttentionRisk[];
}

/** Covers risks that are not closed, except `totalRisks` and `byStatus`. */
export interface RiskSummary {
  totalRisks: number;
  activeRisks: number;
  byStatus: Record<RiskStatus, number>;
  byLevel: Record<RiskLevel, number>;
  inherentTotal: number;
  residualTotal: number;
  heatMap: HeatMapCell[];
  withoutTestCase: AttentionList;
  withFailingTests: AttentionList;
}

export interface RequirementExposure {
  requirementId: string;
  reqId: string;
  title: string;
  businessCriticality: string;
  module: { id: string; name: string };
  activeRisks: number;
  exposure: number;
  highestScore: number;
  highestLevel: RiskLevel;
  testCases: number;
  failingTestCases: number;
}

const projectRisks = (projectId: string) => `/projects/${encodeURIComponent(projectId)}/risks`;
const riskPath = (riskId: string) => `/risks/${encodeURIComponent(riskId)}`;

export const listProjectRisks = async (
  projectId: string,
  query: RiskQuery,
  page: { limit: number; offset: number },
): Promise<{ risks: Risk[]; total: number }> => {
  const response = await api.get<Risk[]>(projectRisks(projectId), { params: { ...query, ...page } });
  return { risks: response.data, total: Number(response.headers['x-total-count']) };
};

export const exportProjectRisks = async (projectId: string, query: RiskQuery): Promise<Blob> => {
  const response = await api.get<Blob>(`${projectRisks(projectId)}/export`, { params: query, responseType: 'blob' });
  return response.data;
};

export const getRiskSummary = async (projectId: string): Promise<RiskSummary> => {
  const response = await api.get<RiskSummary>(`${projectRisks(projectId)}/summary`);
  return response.data;
};

export const getRiskExposure = async (projectId: string): Promise<RequirementExposure[]> => {
  const response = await api.get<RequirementExposure[]>(`${projectRisks(projectId)}/exposure`);
  return response.data;
};

export const createRisk = async (requirementId: string, data: CreateRiskData): Promise<{ id: string }> => {
  const response = await api.post<{ id: string }>(`/requirements/${encodeURIComponent(requirementId)}/risks`, data);
  return response.data;
};

export const getRisk = async (riskId: string): Promise<Risk> => {
  const response = await api.get<Risk>(riskPath(riskId));
  return response.data;
};

export const getRiskHistory = async (riskId: string): Promise<RiskHistoryEntry[]> => {
  const response = await api.get<RiskHistoryEntry[]>(`${riskPath(riskId)}/history`);
  return response.data;
};

export const updateRisk = async (riskId: string, data: UpdateRiskData): Promise<Risk> => {
  const response = await api.patch<Risk>(riskPath(riskId), data);
  return response.data;
};

export const deleteRisk = async (riskId: string): Promise<void> => {
  await api.delete(riskPath(riskId));
};
