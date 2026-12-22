import { api } from '../api-client';
import type { ExecutionStatus } from './automation';
import type { Project } from './projects';

/** `percent` is null when `total` is 0: nothing to measure is not the same as 0%. */
export interface Ratio {
  percent: number | null;
  part: number;
  total: number;
}

interface QualityFigures {
  openDefects: { critical: number; high: number };
  /** Requirements with a test case and no open critical defect. */
  coverage: Ratio;
  /** Latest recorded result per test case. */
  passRate: Ratio;
  activeCycles: number;
}

export interface LastRun {
  id: string;
  runId: string;
  status: ExecutionStatus;
  createdAt: string;
  automationProject: string;
}

export interface ProjectSummary extends Project, QualityFigures {
  lastRun: LastRun | null;
}

export interface DashboardTotals extends QualityFigures {
  projects: number;
}

export interface ActivityEntry {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  projectId: string | null;
  createdAt: string;
  user: { id: string; firstName: string; lastName: string };
}

export interface DashboardSummary {
  totals: DashboardTotals;
  projects: ProjectSummary[];
  /** Null when the role may not read the audit trail. */
  recentActivity: ActivityEntry[] | null;
}

export const getDashboardSummary = async (): Promise<DashboardSummary> => {
  const response = await api.get<DashboardSummary>('/projects/dashboard/summary');
  return response.data;
};
