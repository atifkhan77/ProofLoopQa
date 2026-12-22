export interface ProjectRow {
  id: string;
  name: string;
  description: string | null;
  createdAt: Date;
}

export interface DefectCount {
  projectId: string;
  severity: string;
  count: number;
}

export interface RequirementCount {
  projectId: string;
  total: number;
  covered: number;
}

/** Test cases with a recorded latest result, and how many of those results are PASSED. */
export interface ResultCount {
  projectId: string;
  executed: number;
  passed: number;
}

export interface LastRun {
  projectId: string;
  id: string;
  runId: string;
  status: string;
  createdAt: Date;
  automationProject: string;
}
