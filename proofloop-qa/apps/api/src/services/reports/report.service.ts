import type { ReportQuery } from '../../validations/report.validation';
import { buildAutomation, type AutomationReport } from './automation';
import { buildComparison } from './comparison';
import { buildCoverage, type CoverageReport } from './coverage';
import { buildDefects, type DefectReport } from './defects';
import { DEFINITIONS } from './definitions';
import { buildExecution, executedCases, manualTimeline, overallPassRate, totalsBySource, type LatestCounts } from './execution';
import { sum } from './numbers';
import { dayBoundaries, type ReportPeriod } from './period';
import * as queries from './queries';
import { buildRisks } from './risks';

interface FilterData {
  modules: Awaited<ReturnType<typeof queries.loadModules>>;
  cycleList: Awaited<ReturnType<typeof queries.loadTestCycles>>;
  cycle: Awaited<ReturnType<typeof queries.findTestCycle>>;
}

/** Everything except the filter data, which the caller has already used to check the filters. */
async function loadFigures(scope: queries.Scope, period: ReportPeriod, now: Date) {
  const bounds = dayBoundaries(period.previousFrom, period.days * 2, period.timeZone);
  const previous = { start: bounds[0], end: bounds[period.days] };
  const current = { start: bounds[period.days], end: bounds[period.days * 2] };
  const [executions, latest, previousLatest, coverageCounts, requirements, activeDefects, defectFlow, testCases, risks, activeCycles] = await Promise.all([
    queries.loadExecutions(scope, bounds),
    queries.loadLatestCounts(scope, current),
    queries.loadLatestCounts(scope, previous),
    queries.loadCoverageCounts(scope, current),
    queries.loadRequirements(scope, current),
    queries.loadActiveDefects(scope, now),
    queries.loadDefectFlow(scope, current, previous),
    queries.loadTestCases(scope),
    queries.loadRisks(scope),
    queries.countActiveCycles(scope.projectId),
  ]);
  return {
    previousRows: executions.filter((row) => row.day < period.days),
    currentRows: executions.filter((row) => row.day >= period.days).map((row) => ({ ...row, day: row.day - period.days })),
    latest, previousLatest, coverageCounts, requirements, activeDefects, defectFlow, testCases, risks, activeCycles,
  };
}

interface SummaryParts {
  coverage: CoverageReport;
  automation: AutomationReport;
  defects: DefectReport;
  latest: LatestCounts;
  totalDefects: number;
  activeCycles: number;
}

/** Field names predate the sections and are kept for existing clients. */
const buildSummary = ({ coverage, automation, defects, latest, totalDefects, activeCycles }: SummaryParts) => ({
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
  totalExecuted: executedCases(latest),
  totalPassed: latest.passed,
  totalFailed: latest.failed,
  totalBlocked: latest.blocked,
  totalSkipped: latest.skipped,
  overallPassRate: overallPassRate(latest),
  activeTestCycles: activeCycles,
});

export type ReportResult =
  | { ok: true; report: Awaited<ReturnType<typeof composeReport>> }
  | { ok: false; missing: 'Module' | 'Test cycle' };

export async function buildReport(project: { id: string; name: string }, query: ReportQuery, now: Date): Promise<ReportResult> {
  const [modules, cycleList, cycle] = await Promise.all([
    queries.loadModules(project.id),
    queries.loadTestCycles(project.id),
    query.testCycleId ? queries.findTestCycle(project.id, query.testCycleId) : null,
  ]);
  if (query.moduleId && !modules.some((module) => module.id === query.moduleId)) return { ok: false, missing: 'Module' };
  if (query.testCycleId && !cycle) return { ok: false, missing: 'Test cycle' };
  return { ok: true, report: await composeReport(project, query, now, { modules, cycleList, cycle }) };
}

async function composeReport(
  project: { id: string; name: string },
  { period, moduleId, testCycleId }: ReportQuery,
  now: Date,
  { modules, cycleList, cycle }: FilterData,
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

  const coverage = buildCoverage(figures.coverageCounts, figures.requirements);
  const automation = buildAutomation(figures.testCases, shownModules);
  const defects = buildDefects(figures.activeDefects, shownModules, figures.defectFlow);
  const execution = buildExecution(figures.currentRows, period.from, period.days, isFiltered);

  return {
    project: { id: project.id, name: project.name },
    generatedAt: now.toISOString(),
    period,
    filters: {
      module: shownModules.filter((module) => module.id === moduleId).map(({ id, name }) => ({ id, name }))[0] ?? null,
      testCycle: cycle,
    },
    filterOptions: { modules: modules.map(({ id, name }) => ({ id, name })), testCycles: cycleList.cycles, isTestCycleListTruncated: cycleList.isTruncated },
    summary: buildSummary({
      coverage, automation, defects, latest: figures.latest, totalDefects: figures.defectFlow.total, activeCycles: figures.activeCycles,
    }),
    comparison: buildComparison(
      { latest: figures.latest, sources: execution.sources },
      { latest: figures.previousLatest, sources: totalsBySource(figures.previousRows, isFiltered) },
      figures.defectFlow,
    ),
    requirementCoverage: coverage,
    execution,
    passRateTimeline: manualTimeline(figures.currentRows, period.from),
    defectDensity: defects,
    automation,
    risks: figures.risks && buildRisks(figures.risks, moduleId),
    definitions: DEFINITIONS,
  };
}

export type ProjectReport = Awaited<ReturnType<typeof composeReport>>;
