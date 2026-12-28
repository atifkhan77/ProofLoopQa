import { prisma } from '../../db';
import { analyseRequirement, type QualityReport } from './quality-analyser';
import { RULES } from './quality-rules';
import { findSimilar } from './similarity';

/** Sent with every report so that no client can present the result as AI output. */
const METHOD = 'rule-based' as const;

const analysedFields = {
  id: true,
  reqId: true,
  title: true,
  description: true,
  acceptanceCriteria: { select: { description: true } },
} as const;

const criteriaTexts = (criteria: ReadonlyArray<{ description: string }>) => criteria.map((item) => item.description);

export async function getRequirementQuality(id: string, organizationId: string) {
  const requirement = await prisma.requirement.findFirst({
    where: { id, project: { organizationId } },
    select: { ...analysedFields, projectId: true },
  });
  if (!requirement) return null;

  const inProject = await prisma.requirement.findMany({
    where: { projectId: requirement.projectId },
    select: { id: true, reqId: true, title: true, description: true },
  });
  const similar = findSimilar(inProject, id).get(id) ?? [];
  const report = analyseRequirement({ ...requirement, acceptanceCriteria: criteriaTexts(requirement.acceptanceCriteria) }, similar);
  return { id, reqId: requirement.reqId, method: METHOD, ...report, duplicates: similar };
}

/** Quality of every requirement in a project. `averageScore` is null when there is nothing to analyse. */
export async function getProjectQuality(projectId: string) {
  const requirements = await prisma.requirement.findMany({ where: { projectId }, select: analysedFields, orderBy: { reqId: 'asc' } });
  const similar = findSimilar(requirements);
  const reports = requirements.map(({ id, reqId, title, description, acceptanceCriteria }) => ({
    id,
    reqId,
    title,
    ...analyseRequirement({ title, description, acceptanceCriteria: criteriaTexts(acceptanceCriteria) }, similar.get(id)),
  }));
  return {
    method: METHOD,
    averageScore: averageScore(reports),
    analysedCount: reports.length,
    byRule: countByRule(reports),
    rules: Object.values(RULES),
    requirements: reports.map(({ id, reqId, title, score, findings }) => ({ id, reqId, title, score, findingCount: findings.length })),
  };
}

const averageScore = (reports: readonly QualityReport[]) =>
  reports.length === 0 ? null : Math.round(reports.reduce((sum, report) => sum + report.score, 0) / reports.length);

/** Requirements affected per rule, most frequent first. */
function countByRule(reports: readonly QualityReport[]) {
  return Object.values(RULES)
    .map(({ id, name, severity }) => ({
      ruleId: id,
      ruleName: name,
      severity,
      requirements: reports.filter((report) => report.deductions.some((deduction) => deduction.ruleId === id)).length,
    }))
    .filter((entry) => entry.requirements > 0)
    .sort((a, b) => b.requirements - a.requirements);
}
