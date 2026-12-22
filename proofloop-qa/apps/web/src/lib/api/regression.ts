import { api } from '../api-client';
import type { CycleStatus, ExecutionStatus, TestCycleStats } from './test-cycles';

export type ScoreFactor = 'changeImpact' | 'requirementRisk' | 'failureHistory' | 'openDefects' | 'staleness' | 'priority';

export interface Contribution {
  factor: ScoreFactor;
  points: number;
  max: number;
  reason: string;
}

export interface ScoredTestCase {
  id: string;
  tcId: string;
  title: string;
  priority: string;
  requirement: { id: string; reqId: string; title: string; moduleId: string; moduleName: string } | null;
  score: number;
  neverRun: boolean;
  lastResult: { status: 'PASSED' | 'FAILED'; at: string } | null;
  riskScore: number;
  contributions: Contribution[];
}

export interface SelectedTestCase extends ScoredTestCase {
  selectedFor: 'RISK_COVERAGE' | 'SCORE';
}

export interface CoverageCount {
  total: number;
  covered: number;
  percent: number | null;
}

export interface RequirementRisk {
  id: string;
  reqId: string;
  title: string;
  riskScore: number;
}

export interface SuiteProposal {
  budget: number;
  maxScore: number;
  highRiskThreshold: number;
  totalTestCases: number;
  neverRunCount: number;
  selected: SelectedTestCase[];
  coverage: {
    highRisk: CoverageCount;
    requirements: CoverageCount;
    withoutTestCase: RequirementRisk[];
    overBudget: RequirementRisk[];
  };
  /** Best ranked test cases outside the proposal, at most 100; `notSelectedCount` counts all. */
  alternatives: ScoredTestCase[];
  notSelectedCount: number;
}

export interface SelectionRequest {
  budget: number;
  changedModuleIds: string[];
  changedRequirementIds: string[];
}

export interface HistoryPoint {
  status: 'PASSED' | 'FAILED';
  at: string;
  source: 'CYCLE' | 'AUTOMATION';
  label: string;
  retried?: boolean;
}

export interface StabilityItem {
  id: string;
  tcId: string;
  title: string;
  flakiness: { sample: number; transitions: number; rate: number | null; isFlaky: boolean };
  /** Oldest first. */
  recent: HistoryPoint[];
}

export interface RegressedItem extends StabilityItem {
  regression: { lastPassedAt: string; failingSince: string; consecutiveFailures: number };
}

export interface StabilityReport {
  measured: number;
  tooFewResults: number;
  withoutResults: number;
  flaky: StabilityItem[];
  regressions: RegressedItem[];
  automationResults: number;
  rules: { minSample: number; window: number; flakyRate: number; maxAutomationRuns: number };
}

export type ComparisonGroup = 'newlyFailing' | 'stillFailing' | 'fixed' | 'stillPassing' | 'notComparable' | 'added' | 'removed';

export interface ComparedTestCase {
  testCaseId: string;
  tcId: string;
  title: string;
  baseStatus: ExecutionStatus | null;
  targetStatus: ExecutionStatus | null;
}

export interface ComparedCycle {
  id: string;
  cycleId: string;
  name: string;
  status: CycleStatus;
  createdAt: string;
  stats: TestCycleStats;
}

export interface CycleComparison {
  base: ComparedCycle;
  target: ComparedCycle;
  groups: Record<ComparisonGroup, ComparedTestCase[]>;
}

const path = (projectId: string, action: string) => `/projects/${encodeURIComponent(projectId)}/regression/${action}`;

export const proposeSuite = async (projectId: string, request: SelectionRequest): Promise<SuiteProposal> =>
  (await api.post<SuiteProposal>(path(projectId, 'selection'), request)).data;

export const getStability = async (projectId: string): Promise<StabilityReport> =>
  (await api.get<StabilityReport>(path(projectId, 'stability'))).data;

export const compareCycles = async (projectId: string, base: string, target: string): Promise<CycleComparison> =>
  (await api.get<CycleComparison>(path(projectId, 'compare'), { params: { base, target } })).data;
