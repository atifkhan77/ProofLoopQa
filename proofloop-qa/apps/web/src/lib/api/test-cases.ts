import { api } from '../api-client';

export type TestCasePriority = 'HIGH' | 'MEDIUM' | 'LOW';
export type TestType = 'UI' | 'API' | 'DATABASE' | 'REGRESSION' | 'FUNCTIONAL' | 'SECURITY';
export type AutomationStatus = 'MANUAL' | 'AUTOMATED' | 'IN_PROGRESS';

export interface TestStep {
  id: string;
  stepNumber: number; // server-assigned, 1..n
  action: string;
  expectedResult: string;
}

export interface TestCase {
  id: string;
  tcId: string;
  title: string;
  description: string | null;
  preconditions: string | null;
  testData: string | null;
  priority: TestCasePriority;
  testType: TestType;
  automationStatus: AutomationStatus;
  projectId: string;
  requirementId: string | null;
  requirement?: { reqId: string; title: string } | null; // list/detail only
  steps?: TestStep[]; // create/detail only
  _count?: { steps: number }; // list/detail only
  usage?: TestCaseUsage; // list/detail only
  tags: string[];
  createdAt: string;
  updatedAt: string; // version for optimistic concurrency
}

/** What a delete removes (executions, scripts) or unlinks (defects). */
export interface TestCaseUsage {
  executions: number;
  scripts: number;
  defects: number;
}

/** POST body. Steps carry no stepNumber: the server numbers them by array order. */
export interface CreateTestCaseData {
  tcId: string;
  title: string;
  description?: string;
  preconditions?: string;
  testData?: string;
  priority: TestCasePriority;
  testType: TestType;
  automationStatus: AutomationStatus;
  requirementId?: string;
  tags?: string[];
  steps?: { action: string; expectedResult: string }[];
}

/** PATCH body. Omitted = unchanged, '' clears; `steps` replaces the whole list. The ID is fixed. */
export type UpdateTestCaseData = Partial<Omit<CreateTestCaseData, 'tcId'>> & { updatedAt: string };

export type TestCaseSort = 'createdAt' | 'updatedAt' | 'tcId' | 'title' | 'priority';

export interface TestCaseFilter {
  q?: string;
  priority?: string;
  testType?: string;
  automationStatus?: string;
  requirementId?: string; // 'none' = without a requirement
  tag?: string;
}

export interface TestCasePageQuery extends TestCaseFilter {
  sort: TestCaseSort;
  order: 'asc' | 'desc';
  limit: number;
  offset: number;
}

export type BulkChange =
  | { action: 'setPriority'; priority: string }
  | { action: 'setAutomationStatus'; automationStatus: string }
  | { action: 'addTags' | 'removeTags'; tags: string[] }
  | { action: 'delete' };

export interface TestCaseHistory {
  lastResult: { status: string; executedAt: string | null } | null;
  /** Latest first, at most 100; `totalExecutions` counts all. */
  executions: {
    id: string;
    status: string;
    notes: string | null;
    executedAt: string | null;
    testCycle: { id: string; cycleId: string; name: string; status: string };
    executedBy: { id: string; firstName: string; lastName: string } | null;
  }[];
  totalExecutions: number;
  defects: { id: string; bugId: string; title: string; severity: string; status: string; createdAt: string }[];
}

export interface DesignHint {
  rule: string;
  message: string;
}

export interface ProjectHints {
  analyzed: number;
  results: { testCaseId: string; tcId: string; title: string; hints: DesignHint[] }[];
}

export interface ImportReport {
  total: number;
  valid: number;
  created: number;
  errors: { line: number; column: string | null; message: string }[];
  rows: { line: number; tcId: string; title: string; priority: string; testType: string; stepCount: number }[];
}

const enc = encodeURIComponent;

export const getProjectTestCases = async (projectId: string): Promise<TestCase[]> => {
  const response = await api.get<TestCase[]>(`/projects/${encodeURIComponent(projectId)}/test-cases`);
  return response.data;
};

export const getTestCase = async (testCaseId: string): Promise<TestCase> => {
  const response = await api.get<TestCase>(`/test-cases/${encodeURIComponent(testCaseId)}`);
  return response.data;
};

export const createTestCase = async (projectId: string, data: CreateTestCaseData): Promise<TestCase> => {
  const response = await api.post<TestCase>(`/projects/${encodeURIComponent(projectId)}/test-cases`, data);
  return response.data;
};

export const getProjectTestCasesPage = async (projectId: string, query: TestCasePageQuery): Promise<{ items: TestCase[]; total: number }> => {
  const response = await api.get<TestCase[]>(`/projects/${enc(projectId)}/test-cases`, { params: query });
  return { items: response.data, total: Number(response.headers['x-total-count'] ?? response.data.length) };
};

export const updateTestCase = async (testCaseId: string, data: UpdateTestCaseData): Promise<TestCase> => {
  const response = await api.patch<TestCase>(`/test-cases/${enc(testCaseId)}`, data);
  return response.data;
};

export const deleteTestCase = async (testCaseId: string): Promise<void> => {
  await api.delete(`/test-cases/${enc(testCaseId)}`);
};

export const duplicateTestCase = async (testCaseId: string): Promise<TestCase> => {
  const response = await api.post<TestCase>(`/test-cases/${enc(testCaseId)}/duplicate`);
  return response.data;
};

export const bulkChangeTestCases = async (projectId: string, ids: string[], change: BulkChange): Promise<number> => {
  const response = await api.post<{ count: number }>(`/projects/${enc(projectId)}/test-cases/bulk`, { ids, ...change });
  return response.data.count;
};

export const getTestCaseHistory = async (testCaseId: string): Promise<TestCaseHistory> => {
  const response = await api.get<TestCaseHistory>(`/test-cases/${enc(testCaseId)}/history`);
  return response.data;
};

export const getTestCaseHints = async (testCaseId: string): Promise<DesignHint[]> => {
  const response = await api.get<{ hints: DesignHint[] }>(`/test-cases/${enc(testCaseId)}/lint`);
  return response.data.hints;
};

export const getProjectHints = async (projectId: string): Promise<ProjectHints> => {
  const response = await api.get<ProjectHints>(`/projects/${enc(projectId)}/test-cases/lint`);
  return response.data;
};

export const getProjectTestCaseTags = async (projectId: string): Promise<{ tag: string; count: number }[]> => {
  const response = await api.get<{ tag: string; count: number }[]>(`/projects/${enc(projectId)}/test-cases/tags`);
  return response.data;
};

/** CSV of the matching test cases. A Blob keeps the byte order mark that Excel needs. */
export const exportTestCases = async (projectId: string, filter: TestCaseFilter): Promise<Blob> => {
  const response = await api.get<Blob>(`/projects/${enc(projectId)}/test-cases/export`, { params: filter, responseType: 'blob' });
  return response.data;
};

/** `dryRun` only checks the file; otherwise all of its test cases are created, or none. */
export const importTestCases = async (projectId: string, file: Blob, dryRun: boolean): Promise<ImportReport> => {
  const response = await api.post<ImportReport>(`/projects/${enc(projectId)}/test-cases/import`, file, {
    params: { dryRun },
    headers: { 'Content-Type': 'text/csv' },
  });
  return response.data;
};

/** Step count whether the object came from the list (_count) or from create (steps[]). */
export const stepCount = (tc: TestCase): number => tc._count?.steps ?? tc.steps?.length ?? 0;
