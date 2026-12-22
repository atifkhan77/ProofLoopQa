import { api } from '../api-client';
import type { RiskLevel } from './risks';
import type { AutomationStatus, TestType } from './test-cases';
import type { DefectSeverity, DefectStatus } from './defects';
import type { RequirementPriority, RequirementStatus } from './requirements';
import type { ExecutionStatus } from './test-cycles';

export interface LatestResult {
  testCaseId: string;
  status: ExecutionStatus;
  executedAt: string | null;
  cycleId: string;
}

export interface TraceabilityRow {
  id: string;
  reqId: string;
  title: string;
  module: {
    id: string;
    name: string;
  };
  risks: {
    id: string;
    title: string;
    level: RiskLevel;
    riskScore: number;
  }[];
  testCases: {
    id: string;
    tcId: string;
    title: string;
    testType: TestType;
    automationStatus: AutomationStatus;
  }[];
  /** Only test cases that have a recorded result. */
  latestResults: LatestResult[];
  /** Non-CLOSED defects linked through this requirement's test cases. */
  activeDefects: {
    id: string;
    bugId: string;
    title: string;
    status: DefectStatus;
    severity: DefectSeverity;
  }[];
  hasTestCoverage: boolean;
  hasRisksIdentified: boolean;
  hasActiveDefects: boolean;
}

export const getTraceabilityMatrix = async (projectId: string): Promise<TraceabilityRow[]> => {
  const response = await api.get<TraceabilityRow[]>(`/projects/${encodeURIComponent(projectId)}/traceability`);
  return response.data;
};

export interface CoverageGaps {
  totalRequirements: number;
  /** null when the project has no requirements. */
  coveragePercent: number | null;
  requirementsWithoutTests: {
    id: string;
    reqId: string;
    title: string;
    priority: RequirementPriority;
    status: RequirementStatus;
    module: { id: string; name: string };
  }[];
  testCasesWithoutRequirement: {
    id: string;
    tcId: string;
    title: string;
    testType: TestType;
    latestResult: LatestResult | null;
  }[];
}

export const getCoverageGaps = async (projectId: string): Promise<CoverageGaps> => {
  const response = await api.get<CoverageGaps>(`/projects/${encodeURIComponent(projectId)}/traceability/gaps`);
  return response.data;
};

export const exportTraceabilityCsv = async (projectId: string): Promise<Blob> => {
  const response = await api.get<Blob>(`/projects/${encodeURIComponent(projectId)}/traceability/export`, { responseType: 'blob' });
  return response.data;
};
