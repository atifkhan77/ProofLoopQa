import type { DefectCount, LastRun, ProjectRow, RequirementCount, ResultCount } from './types';

/** Rounded down, so 100 always means "all of them". Null when there is nothing to measure. */
export const percentOf = (part: number, total: number): number | null => (total === 0 ? null : Math.floor((part * 100) / total));

export interface DashboardRows {
  projects: ProjectRow[];
  defects: DefectCount[];
  requirements: RequirementCount[];
  results: ResultCount[];
  activeCycles: Array<{ projectId: string; count: number }>;
  lastRuns: LastRun[];
}

const byProject = <T extends { projectId: string }>(rows: T[]) => new Map(rows.map((row) => [row.projectId, row]));

const ratio = (part: number, total: number) => ({ percent: percentOf(part, total), part, total });

/** Joins the grouped rows per project, keeping the order of `projects`. */
export function buildProjectSummaries(rows: DashboardRows) {
  const requirements = byProject(rows.requirements);
  const results = byProject(rows.results);
  const cycles = byProject(rows.activeCycles);
  const runs = byProject(rows.lastRuns);
  const defects = new Map(rows.defects.map((row) => [`${row.projectId}:${row.severity}`, row.count]));

  return rows.projects.map((project) => {
    const requirement = requirements.get(project.id);
    const result = results.get(project.id);
    const run = runs.get(project.id);
    return {
      ...project,
      openDefects: { critical: defects.get(`${project.id}:CRITICAL`) ?? 0, high: defects.get(`${project.id}:HIGH`) ?? 0 },
      coverage: ratio(requirement?.covered ?? 0, requirement?.total ?? 0),
      passRate: ratio(result?.passed ?? 0, result?.executed ?? 0),
      activeCycles: cycles.get(project.id)?.count ?? 0,
      lastRun: run ? { id: run.id, runId: run.runId, status: run.status, createdAt: run.createdAt, automationProject: run.automationProject } : null,
    };
  });
}

export type ProjectSummary = ReturnType<typeof buildProjectSummaries>[number];

const sum = (projects: ProjectSummary[], read: (project: ProjectSummary) => number) =>
  projects.reduce((total, project) => total + read(project), 0);

/** Totals add up the underlying counts: averaging percentages would let a tiny project outweigh a large one. */
export function buildTotals(projects: ProjectSummary[]) {
  return {
    projects: projects.length,
    openDefects: { critical: sum(projects, (p) => p.openDefects.critical), high: sum(projects, (p) => p.openDefects.high) },
    coverage: ratio(sum(projects, (p) => p.coverage.part), sum(projects, (p) => p.coverage.total)),
    passRate: ratio(sum(projects, (p) => p.passRate.part), sum(projects, (p) => p.passRate.total)),
    activeCycles: sum(projects, (p) => p.activeCycles),
  };
}
