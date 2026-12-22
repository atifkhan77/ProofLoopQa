import { api } from '../api-client';

export type CycleStatus = 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'ABORTED';
export type ExecutionStatus = 'PENDING' | 'PASSED' | 'FAILED' | 'SKIPPED' | 'BLOCKED';

export interface TestCycleStats {
  totalCount: number;
  passedCount: number;
  failedCount: number;
  skippedCount: number;
  pendingCount: number;
  blockedCount: number;
  /** Everything that is not PENDING. */
  executedCount: number;
  /** Passed test cases in percent of ALL test cases in the cycle. */
  passRate: number;
  /** Executed test cases in percent of all. */
  progress: number;
  /** Passed in percent of passed + failed; null while there is no such result. */
  executedPassRate: number | null;
}

export interface TestStep {
  id: string;
  stepNumber: number;
  action: string;
  expectedResult: string;
}

export interface TestCaseInExecution {
  id: string;
  tcId: string;
  title: string;
  description?: string | null;
  priority: string;
  testType: string;
  preconditions?: string | null;
  testData?: string | null;
  steps?: TestStep[];
}

export interface DefectInExecution {
  id: string;
  bugId: string;
  title: string;
  severity: string;
  status: string;
  jiraTicketId?: string | null;
}

export interface TestExecution {
  id: string;
  status: ExecutionStatus;
  notes?: string | null;
  executedAt?: string | null;
  /** Version for optimistic concurrency: send it back when recording a result. */
  updatedAt: string;
  executedBy?: { id: string; firstName: string; lastName: string } | null;
  testCase: TestCaseInExecution;
  defects?: DefectInExecution[];
}

export interface TestCycle {
  id: string;
  cycleId: string;
  name: string;
  description?: string | null;
  status: CycleStatus;
  environment?: { id: string; name: string; baseUrl?: string | null } | null;
  environmentId?: string | null;
  projectId: string;
  project?: { id: string; name: string };
  executions?: TestExecution[];
  stats: TestCycleStats;
  /** Next states the server accepts; only sent with a single cycle. */
  allowedTransitions?: CycleStatus[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateTestCyclePayload {
  name: string;
  description?: string;
  environmentId?: string;
  testCaseIds: string[];
}

export interface UpdateTestCyclePayload {
  name?: string;
  description?: string;
  status?: CycleStatus;
  environmentId?: string;
}

export interface CycleSummary {
  total: number;
  byStatus: Record<CycleStatus, number>;
}

const enc = encodeURIComponent;

/** All cycles of a project, newest first. */
export const getProjectTestCycles = async (projectId: string): Promise<TestCycle[]> => {
  const res = await api.get<TestCycle[]>(`/projects/${enc(projectId)}/test-cycles`);
  return res.data;
};

export const getProjectTestCyclePage = async (
  projectId: string,
  query: { status?: CycleStatus; limit: number; offset: number },
): Promise<{ items: TestCycle[]; total: number }> => {
  const res = await api.get<TestCycle[]>(`/projects/${enc(projectId)}/test-cycles`, { params: query });
  return { items: res.data, total: Number(res.headers['x-total-count']) };
};

export const getTestCycleSummary = async (projectId: string): Promise<CycleSummary> => {
  const res = await api.get<CycleSummary>(`/projects/${enc(projectId)}/test-cycles/summary`);
  return res.data;
};

export const createTestCycle = async (projectId: string, data: CreateTestCyclePayload): Promise<TestCycle> => {
  const res = await api.post<TestCycle>(`/projects/${enc(projectId)}/test-cycles`, data);
  return res.data;
};

export const getTestCycle = async (cycleId: string): Promise<TestCycle> => {
  const res = await api.get<TestCycle>(`/test-cycles/${enc(cycleId)}`);
  return res.data;
};

export const updateTestCycle = async (cycleId: string, data: UpdateTestCyclePayload): Promise<TestCycle> => {
  const res = await api.patch<TestCycle>(`/test-cycles/${enc(cycleId)}`, data);
  return res.data;
};

export const deleteTestCycle = async (cycleId: string): Promise<void> => {
  await api.delete(`/test-cycles/${enc(cycleId)}`);
};

/** New planned cycle with the same test cases and no results. */
export const cloneTestCycle = async (cycleId: string): Promise<TestCycle> => {
  const res = await api.post<TestCycle>(`/test-cycles/${enc(cycleId)}/clone`, {});
  return res.data;
};

/** New planned cycle with only the failed test cases. */
export const rerunFailedTests = async (cycleId: string): Promise<TestCycle> => {
  const res = await api.post<TestCycle>(`/test-cycles/${enc(cycleId)}/rerun-failed`, {});
  return res.data;
};

export const addTestCasesToCycle = async (
  cycleId: string,
  testCaseIds: string[],
): Promise<{ addedCount: number; alreadyPresentCount: number }> => {
  const res = await api.post<{ addedCount: number; alreadyPresentCount: number }>(`/test-cycles/${enc(cycleId)}/test-cases`, { testCaseIds });
  return res.data;
};

export const removeTestCaseFromCycle = async (cycleId: string, testCaseId: string): Promise<void> => {
  await api.delete(`/test-cycles/${enc(cycleId)}/test-cases/${enc(testCaseId)}`);
};

export const recordExecution = async (
  executionId: string,
  data: { status: ExecutionStatus; notes?: string; updatedAt?: string },
): Promise<TestExecution & { suggestDefect: boolean }> => {
  const res = await api.patch<TestExecution & { suggestDefect: boolean }>(`/test-executions/${enc(executionId)}`, data);
  return res.data;
};

/** One result for several test cases; nothing is saved when one of them changed in the meantime. */
export const recordBulkResults = async (
  cycleId: string,
  data: { status: ExecutionStatus; executions: Array<{ id: string; updatedAt: string }> },
): Promise<{ updatedCount: number }> => {
  const res = await api.post<{ updatedCount: number }>(`/test-cycles/${enc(cycleId)}/results`, data);
  return res.data;
};
