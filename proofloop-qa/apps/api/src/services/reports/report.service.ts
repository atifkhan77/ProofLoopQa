import type { ReportQuery } from '../../validations/report.validation';
import { loadRisksForAnalysis } from '../risks/risk.service';
import { buildAutomation, type AutomationReport } from './automation';
import { buildComparison } from './comparison';
import { buildCoverage, type CoverageReport } from './coverage';
import { buildDefects, type DefectReport } from './defects';
import { DEFINITIONS } from './definitions';
import { buildExecution, manualTimeline, totalsBySource, type SourceTotals } from './execution';
import { sum } from './numbers';
import { dayBoundaries, type ReportPeriod } from './period';
import * as queries from './queries';
import { buildRisks } from './risks';

const ACTIVE_CYCLE = ['PLANNED', 'IN_PROGRESS'];

type Cycle = Awaited<ReturnType<typeof queries.loadTestCycles>>[number];

/** Everything except the module and cycle lists, which the caller has already used to check the filters. */
async function loadFigures(scope: queries.Scope, period: ReportPeriod, now: Date) {
  const bounds = dayBoundaries(period.previousFrom, period.days * 2, period.timeZone);
  const previous = { start: bounds[0], end: bounds[period.days] };
  const current = { start: bounds[period.days], end: bounds[period.days * 2] };
  const [executions, requirements, activeDefects, defectFlow, testCases, risks] = await Promise.all([
    queries.loadExecutions(scope, bounds),
    queries.loadRequirements(scope, current),
    queries.loadActiveDefects(scope, now),
    queries.loadDefectFlow(scope, current, previous),
    queries.loadTestCases(scope),
    loadRisksForAnalysis(scope.projectId),
  ]);
  return {
    previousRows: executions.filter((row) => row.day < period.days),
    currentRows: executions.filter((row) => row.day >= period.days).map((row) => ({ ...row, day: row.day - period.days })),
    requirements, activeDefects, defectFlow, testCases, risks,
  };
}

interface SummaryParts {
  coverage: CoverageReport;
  automation: AutomationReport;
  defects: DefectReport;
  manual: SourceTotals;
  totalDefects: number;
  cycles: Cycle[];
}

/** Field names predate the sections and are kept for existing clients. */
const buildSummary = ({ coverage, automation, defects, manual, totalDefects, cycles }: SummaryParts) => ({
  totalRequirements: coverage.totalRequirements,
  coveredRequirements: coverage.coveredRequirements,
  uncoveredNoTestCases: coverage.uncoveredNoTestCases,
  blockedByCriticalBugs: coverage.blockedByCriticalBugs,
  requirementCoverageRate: coverage.coverageRate,
  totalTestCases: automation.total,
  automatedTestCases: automation.automated,
  automationRate: automation.rate,
  totalDefects,
  activeDefects: defects.totalActiveBugs,
  criticalDefects: defects.criticalBugs,
  totalExecuted: manual.total,
  totalPassed: manual.passed,
  totalFailed: manual.failed,
  totalBlocked: manual.blocked,
  totalSkipped: manual.skipped,
  overallPassRate: manual.passRate,
  activeTestCycles: cycles.filter((cycle) => ACTIVE_CYCLE.includes(cycle.status)).length,
});

export type ReportResult =
  | { ok: true; report: Awaited<ReturnType<typeof composeReport>> }
  | { ok: false; missing: 'Module' | 'Test cycle' };

export async function buildReport(project: { id: string; name: string }, query: ReportQuery, now: Date): Promise<ReportResult> {
  const [modules, cycles] = await Promise.all([queries.loadModules(project.id), queries.loadTestCycles(project.id)]);
  if (query.moduleId && !modules.some((module) => module.id === query.moduleId)) return { ok: false, missing: 'Module' };
  if (query.testCycleId && !cycles.some((cycle) => cycle.id === query.testCycleId)) return { ok: false, missing: 'Test cycle' };
  return { ok: true, report: await composeReport(project, query, now, modules, cycles) };
}

async function composeReport(
  project: { id: string; name: string },
  { period, moduleId, testCycleId }: ReportQuery,
  now: Date,
  modules: Awaited<ReturnType<typeof queries.loadModules>>,
  cycles: Cycle[],
) {
  const figures = await loadFigures({ projectId: project.id, moduleId, testCycleId }, period, now);
  const isFiltered = Boolean(moduleId || testCycleId);
  const shownModules = modules
    .filter((module) => !moduleId || module.id === moduleId)
    .map(({ id, name, _count }) => ({
      id,
      name,
      requirementCount: _count.requirements,
      testCaseCount: sum(figures.testCases.filter((row) => row.moduleId === id).map((row) => row.count)),
    }));

  const coverage = buildCoverage(figures.requirements);
  const automation = buildAutomation(figures.testCases, shownModules);
  const defects = buildDefects(figures.activeDefects, shownModules, figures.defectFlow);
  const execution = buildExecution(figures.currentRows, period.from, period.days, isFiltered);
  const manual = execution.sources.manual!; // manual results can always be filtered

  return {
    project: { id: project.id, name: project.name },
    generatedAt: now.toISOString(),
    period,
    filters: {
      module: shownModules.filter((module) => module.id === moduleId).map(({ id, name }) => ({ id, name }))[0] ?? null,
      testCycle: cycles.find((cycle) => cycle.id === testCycleId) ?? null,
    },
    filterOptions: { modules: modules.map(({ id, name }) => ({ id, name })), testCycles: cycles },
    summary: buildSummary({ coverage, automation, defects, manual, totalDefects: figures.defectFlow.total, cycles }),
    comparison: buildComparison(execution.sources, totalsBySource(figures.previousRows, isFiltered), figures.defectFlow),
    requirementCoverage: coverage,
    execution,
    passRateTimeline: manualTimeline(figures.currentRows, period.from),
    defectDensity: defects,
    automation,
    risks: buildRisks(figures.risks, moduleId),
    definitions: DEFINITIONS,
  };
}

export type ProjectReport = Awaited<ReturnType<typeof composeReport>>;
