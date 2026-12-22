import { prisma } from '../../db';
import type { SelectionInput } from '../../validations/regression.validation';
import { currentScoreOf } from '../risks/scoring';
import { invalidField, notFound } from '../test-cycles/errors';
import { countStatuses, cycleStats } from '../test-cycles/stats';
import { compareCycles } from './compare';
import { loadHistory, MAX_AUTOMATION_RUNS } from './history';
import { maxScore, rankTestCases, type ChangeSet, type ScorableTestCase } from './score';
import { HIGH_RISK_SCORE, selectSuite, type RequirementRisk } from './selection';
import { analyseStability, FLAKY_RATE, MIN_SAMPLE, WINDOW } from './stability';

/** Ranked test cases outside the selection that are returned for the review; the count is complete. */
const ALTERNATIVES_LIMIT = 100;

const riskColumns = { riskScore: true, status: true, residualProbability: true, residualImpact: true } as const;

const loadRequirements = (projectId: string) =>
  prisma.requirement.findMany({
    where: { projectId },
    select: { id: true, reqId: true, title: true, module: { select: { id: true, name: true } }, risks: { select: riskColumns } },
  });

const loadTestCases = (projectId: string) =>
  prisma.testCase.findMany({
    where: { projectId },
    select: { id: true, tcId: true, title: true, priority: true, requirementId: true },
  });

/** Severities of open defects per test case, linked directly or through one of its results; each defect counts once. */
async function loadOpenDefects(projectId: string): Promise<Map<string, string[]>> {
  const defects = await prisma.defect.findMany({
    where: { projectId, status: { not: 'CLOSED' } },
    select: { severity: true, testCaseId: true, testExecution: { select: { testCaseId: true } } },
  });
  const byTestCase = new Map<string, string[]>();
  for (const { severity, testCaseId, testExecution } of defects) {
    for (const id of new Set([testCaseId, testExecution?.testCaseId])) {
      if (id) byTestCase.set(id, [...(byTestCase.get(id) ?? []), severity]);
    }
  }
  return byTestCase;
}

type RequirementRow = Awaited<ReturnType<typeof loadRequirements>>[number];

const toRequirementRisk = ({ id, reqId, title, risks }: RequirementRow): RequirementRisk => ({
  id,
  reqId,
  title,
  riskScore: Math.max(0, ...risks.map(currentScoreOf)),
});

/** An unknown ID would silently score nothing, so it is rejected. */
async function toChangeSet(projectId: string, input: SelectionInput, requirements: RequirementRow[]): Promise<ChangeSet | null> {
  const { changedModuleIds, changedRequirementIds } = input;
  if (changedModuleIds.length === 0 && changedRequirementIds.length === 0) return null;
  const modules = await prisma.module.count({ where: { projectId, id: { in: changedModuleIds } } });
  if (modules !== changedModuleIds.length) throw invalidField('changedModuleIds', 'One or more modules do not belong to this project');
  const known = new Set(requirements.map(({ id }) => id));
  if (changedRequirementIds.some((id) => !known.has(id))) {
    throw invalidField('changedRequirementIds', 'One or more requirements do not belong to this project');
  }
  return { moduleIds: new Set(changedModuleIds), requirementIds: new Set(changedRequirementIds) };
}

export async function proposeSuite(projectId: string, input: SelectionInput, now = new Date()) {
  const requirements = await loadRequirements(projectId);
  const changes = await toChangeSet(projectId, input, requirements);
  const [testCases, history, defects] = await Promise.all([loadTestCases(projectId), loadHistory(projectId), loadOpenDefects(projectId)]);

  const requirementById = new Map(requirements.map((requirement) => [requirement.id, requirement]));
  const scorable = testCases.map(({ requirementId, ...testCase }): ScorableTestCase => {
    const requirement = requirementId ? requirementById.get(requirementId) : undefined;
    return {
      ...testCase,
      requirement: requirement
        ? {
            id: requirement.id,
            reqId: requirement.reqId,
            title: requirement.title,
            moduleId: requirement.module.id,
            moduleName: requirement.module.name,
          }
        : null,
      riskScores: requirement?.risks.map(currentScoreOf) ?? [],
      results: history.byTestCase.get(testCase.id) ?? [],
      openDefects: defects.get(testCase.id) ?? [],
    };
  });

  const ranked = rankTestCases(scorable, now, changes);
  const { selected, coverage } = selectSuite(ranked, requirements.map(toRequirementRisk), input.budget);
  const selectedIds = new Set(selected.map(({ id }) => id));
  return {
    budget: input.budget,
    maxScore: maxScore(changes !== null),
    highRiskThreshold: HIGH_RISK_SCORE,
    totalTestCases: ranked.length,
    neverRunCount: ranked.filter(({ neverRun }) => neverRun).length,
    selected,
    coverage,
    alternatives: ranked.filter(({ id }) => !selectedIds.has(id)).slice(0, ALTERNATIVES_LIMIT),
    notSelectedCount: ranked.length - selected.length,
  };
}

export async function getStability(projectId: string) {
  const [testCases, history] = await Promise.all([
    prisma.testCase.findMany({ where: { projectId }, select: { id: true, tcId: true, title: true } }),
    loadHistory(projectId),
  ]);
  const analysis = analyseStability(testCases.map((testCase) => ({ ...testCase, history: history.byTestCase.get(testCase.id) ?? [] })));
  return {
    ...analysis,
    automationResults: history.automationResults,
    rules: { minSample: MIN_SAMPLE, window: WINDOW, flakyRate: FLAKY_RATE, maxAutomationRuns: MAX_AUTOMATION_RUNS },
  };
}

async function loadCycle(projectId: string, id: string, label: string) {
  const cycle = await prisma.testCycle.findFirst({
    where: { id, projectId },
    select: {
      id: true,
      cycleId: true,
      name: true,
      status: true,
      createdAt: true,
      executions: { select: { testCaseId: true, status: true, testCase: { select: { tcId: true, title: true } } } },
    },
  });
  if (!cycle) throw notFound(label);
  const { executions, ...header } = cycle;
  return {
    header: { ...header, stats: cycleStats(countStatuses(executions)) },
    results: executions.map(({ testCase, ...result }) => ({ ...result, ...testCase })),
  };
}

export async function getComparison(projectId: string, baseId: string, targetId: string) {
  const [base, target] = await Promise.all([loadCycle(projectId, baseId, 'Base cycle'), loadCycle(projectId, targetId, 'Compared cycle')]);
  return { base: base.header, target: target.header, groups: compareCycles(base.results, target.results) };
}
