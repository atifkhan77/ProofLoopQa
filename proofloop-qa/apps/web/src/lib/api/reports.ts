import { api } from '../api-client';
import type { CycleStatus } from './test-cycles';

export const EXECUTION_SOURCES = ['manual', 'automation', 'apiCollection', 'apiAdhoc'] as const;
export type ExecutionSource = (typeof EXECUTION_SOURCES)[number];
export type ReportSection = 'summary' | 'coverage' | 'execution' | 'defects' | 'automation' | 'risks';
export type RiskLevelKey = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export type MetricKey =
  | 'passRate' | 'manualResults' | 'automatedTests' | 'apiCollection' | 'apiAdhoc'
  | 'coverage' | 'linked' | 'executed' | 'passing'
  | 'activeDefects' | 'defectsOpened' | 'defectsClosed' | 'density' | 'ageing'
  | 'automationRate' | 'riskExposure' | 'riskScore';

/** Rates are whole percentages, or null when there is nothing to measure. */
type Rate = number | null;

export interface ReportSummary {
  totalRequirements: number;
  coveredRequirements: number;
  uncoveredNoTestCases: number;
  blockedByCriticalBugs: number;
  requirementCoverageRate: Rate;
  totalTestCases: number;
  automatedTestCases: number;
  automationRate: Rate;
  totalDefects: number;
  activeDefects: number;
  criticalDefects: number;
  /** Test cases by their latest manual result in the period. */
  totalExecuted: number;
  totalPassed: number;
  totalFailed: number;
  totalBlocked: number;
  totalSkipped: number;
  overallPassRate: Rate;
  activeTestCycles: number;
}

export interface ComparedMetric {
  key: string;
  name: string;
  definition: MetricKey;
  unit: 'points' | 'count';
  current: number | null;
  previous: number | null;
  change: number | null;
}

export interface RequirementReportItem {
  id: string;
  reqId: string;
  title: string;
  priority: string;
  moduleName: string;
  testCaseCount: number;
  executedCaseCount: number;
  passedCaseCount: number;
  criticalBugsCount: number;
  isCovered: boolean;
  isExecuted: boolean;
  isPassing: boolean;
}

export interface Share {
  count: number;
  rate: Rate;
}

export interface RequirementCoverage {
  totalRequirements: number;
  withTestCase: Share;
  executed: Share;
  passing: Share;
  /** At least one test case and no active critical defect: the figure of the release gate. */
  coveredRequirements: number;
  coverageRate: Rate;
  uncoveredNoTestCases: number;
  blockedByCriticalBugs: number;
  /** True: `requirements` holds only the first ones; the counts cover all. */
  isTruncated: boolean;
  requirements: RequirementReportItem[];
}

export interface SourceTotals {
  passed: number;
  failed: number;
  blocked: number;
  skipped: number;
  total: number;
  passRate: Rate;
  /** Automation only. */
  runs: { passed: number; failed: number } | null;
}

/** null: the source cannot be split by the active module or test cycle filter. */
export type TotalsBySource = Record<ExecutionSource, SourceTotals | null>;

export interface ExecutionBucket {
  from: string;
  to: string;
  sources: TotalsBySource;
}

export interface SeverityCounts {
  activeBugs: number;
  criticalBugs: number;
  highBugs: number;
  mediumBugs: number;
  lowBugs: number;
}

export interface DefectDensityModule extends SeverityCounts {
  id: string;
  name: string;
  requirementCount: number;
  testCaseCount: number;
  density: number | null;
}

export interface AutomationProgress {
  total: number;
  automated: number;
  inProgress: number;
  manual: number;
  rate: Rate;
}

export interface RequirementExposureRow {
  requirementId: string;
  reqId: string;
  title: string;
  module: { id: string; name: string };
  activeRisks: number;
  exposure: number;
  highestScore: number;
  highestLevel: RiskLevelKey;
  testCases: number;
  failingTestCases: number;
}

export interface RiskFigures {
  totalRisks: number;
  activeRisks: number;
  byLevel: Record<RiskLevelKey, number>;
  inherentTotal: number;
  currentTotal: number;
  withoutTestCase: number;
  withFailingTests: number;
  requirements: RequirementExposureRow[];
}

export interface ReportPeriod {
  from: string;
  to: string;
  timeZone: string;
  days: number;
  previousFrom: string;
  previousTo: string;
}

export interface TestCycleOption {
  id: string;
  cycleId: string;
  name: string;
  status: CycleStatus;
}

export interface ReportFilterOptions {
  modules: { id: string; name: string }[];
  /** Newest first. */
  testCycles: TestCycleOption[];
  isTestCycleListTruncated: boolean;
}

export interface ProjectReportsData {
  project: { id: string; name: string };
  generatedAt: string;
  period: ReportPeriod;
  filters: { module: { id: string; name: string } | null; testCycle: TestCycleOption | null };
  filterOptions: ReportFilterOptions;
  summary: ReportSummary;
  comparison: ComparedMetric[];
  requirementCoverage: RequirementCoverage;
  execution: { granularity: 'day' | 'week'; sources: TotalsBySource; buckets: ExecutionBucket[] };
  defectDensity: SeverityCounts & {
    totalActiveBugs: number;
    modules: DefectDensityModule[];
    ageing: (SeverityCounts & { bucket: string })[];
    opened: number;
    closed: number;
    closedWithoutDate: number;
  };
  automation: AutomationProgress & { modules: (AutomationProgress & { id: string; name: string })[] };
  /** null: the register is too large to be analysed in a report. */
  risks: RiskFigures | null;
  definitions: Record<MetricKey, { name: string; text: string }>;
}

export interface ReportQuery {
  from?: string;
  to?: string;
  tz?: string;
  moduleId?: string;
  testCycleId?: string;
}

const reportsUrl = (projectId: string) => `/projects/${encodeURIComponent(projectId)}/reports`;

export const getProjectReports = async (projectId: string, query: ReportQuery = {}): Promise<ProjectReportsData> => {
  const res = await api.get<ProjectReportsData>(reportsUrl(projectId), { params: query });
  return res.data;
};

export const exportReportSection = async (projectId: string, section: ReportSection, query: ReportQuery): Promise<Blob> => {
  const res = await api.get<Blob>(`${reportsUrl(projectId)}/export`, { params: { ...query, section }, responseType: 'blob' });
  return res.data;
};
