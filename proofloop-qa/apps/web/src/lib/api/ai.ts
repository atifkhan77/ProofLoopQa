import { api } from '../api-client';
import type { TestCase, TestCasePriority, TestType } from './test-cases';

export type Technique = 'EQUIVALENCE_PARTITIONING' | 'BOUNDARY' | 'NEGATIVE' | 'STATE' | 'SECURITY';
/** AI = written by a language model. TEMPLATE = derived from the requirement text by fixed rules. */
export type DraftSource = 'AI' | 'TEMPLATE';

/** The part of a draft that is reviewed, edited and saved. */
export interface DraftContent {
  title: string;
  description: string;
  preconditions: string;
  technique: Technique;
  priority: TestCasePriority;
  testType: TestType;
  steps: { action: string; expectedResult: string }[];
}

export interface GeneratedTestCaseDraft extends DraftContent {
  steps: {
    stepNumber: number;
    action: string;
    expectedResult: string;
  }[];
  possibleDuplicate: { testCaseId: string; tcId: string; title: string; similarity: number } | null;
}

export interface GenerateTestCasesResponse {
  requirementId: string;
  reqId: string;
  title: string;
  drafts: GeneratedTestCaseDraft[];
  source: DraftSource;
  model: string | null;
  warning: string | null;
  savedTestCases: TestCase[];
}

export interface AiStatus {
  configured: boolean;
  provider: string | null;
  model: string | null;
}

export interface RequirementCoverage {
  id: string;
  reqId: string;
  title: string;
  description: string;
  acceptanceCriteria: string[];
  businessCriticality: string;
  testCaseCount: number;
  /** null = at least one test goes beyond the happy path. */
  gap: 'NO_TESTS' | 'HAPPY_PATH_ONLY' | null;
  suggestedTechniques: Technique[];
}

export interface CoverageSuggestions {
  totals: { requirements: number; withoutTests: number; happyPathOnly: number; beyondHappyPath: number };
  requirements: RequirementCoverage[];
}

export interface RootCauseAnalysisResult {
  hypothesis: string;
  likelyCulprit: string;
  severityAssessment: string;
  suggestedRemediation: string;
}

export interface DefectRootCauseResponse {
  defectId: string;
  bugId: string;
  hypothesis?: string;
  analysis?: RootCauseAnalysisResult;
  cached?: boolean;
}

export interface ExecutionRootCauseResponse {
  executionId: string;
  runId: string;
  status: string;
  hypothesis?: string;
  analysis?: RootCauseAnalysisResult;
}

export const generateTestCases = async (
  requirementId: string,
  autoSave = false,
): Promise<GenerateTestCasesResponse> => {
  const res = await api.post<GenerateTestCasesResponse>(
    `/requirements/${encodeURIComponent(requirementId)}/ai/generate-test-cases`,
    { autoSave },
  );
  return res.data;
};

/** Stores reviewed drafts as test cases of the requirement: all of them or none. */
export const saveTestCaseDrafts = async (requirementId: string, source: DraftSource, drafts: DraftContent[]): Promise<TestCase[]> => {
  const res = await api.post<TestCase[]>(`/requirements/${encodeURIComponent(requirementId)}/ai/test-cases`, { source, drafts });
  return res.data;
};

export const getAiStatus = async (): Promise<AiStatus> => {
  const res = await api.get<AiStatus>('/ai/status');
  return res.data;
};

/** Every requirement of the project with its test gap, biggest gap first. */
export const getCoverageSuggestions = async (projectId: string): Promise<CoverageSuggestions> => {
  const res = await api.get<CoverageSuggestions>(`/projects/${encodeURIComponent(projectId)}/ai/coverage-suggestions`);
  return res.data;
};

export const getDefectRootCause = async (
  defectId: string,
  refresh = false,
): Promise<DefectRootCauseResponse> => {
  const res = await api.get<DefectRootCauseResponse>(
    `/defects/${encodeURIComponent(defectId)}/root-cause${refresh ? '?refresh=true' : ''}`,
  );
  return res.data;
};

export const getExecutionRootCause = async (
  executionId: string,
): Promise<ExecutionRootCauseResponse> => {
  const res = await api.get<ExecutionRootCauseResponse>(
    `/automation/executions/${encodeURIComponent(executionId)}/root-cause`,
  );
  return res.data;
};
