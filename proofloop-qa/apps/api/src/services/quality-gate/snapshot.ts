import { prisma } from '../../db';
import type { CycleResults, GateRisk, GateSnapshot } from './evaluate';

const ACTIVE = { not: 'CLOSED' };

/** Latest result per test case (rule: GateSnapshot.latestResults), counted per cycle in the database. */
const loadLatestResults = (projectId: string) =>
  prisma.$queryRaw<CycleResults[]>`
    WITH latest AS (
      SELECT DISTINCT ON (e."testCaseId") e."testCycleId", e."status", COALESCE(e."executedAt", e."updatedAt") AS "at"
      FROM "TestExecution" e
      JOIN "TestCycle" c ON c."id" = e."testCycleId"
      WHERE c."projectId" = ${projectId} AND e."status" <> 'PENDING'
      ORDER BY e."testCaseId", COALESCE(e."executedAt", e."updatedAt") DESC, e."id"
    )
    SELECT c."cycleId", c."name",
      COUNT(*)::int AS "executed",
      (COUNT(*) FILTER (WHERE l."status" = 'PASSED'))::int AS "passed"
    FROM latest l
    JOIN "TestCycle" c ON c."id" = l."testCycleId"
    GROUP BY c."id"
    ORDER BY MAX(l."at") DESC, c."cycleId" DESC`;

/** Requirements with a test case whose latest PASSED/FAILED result is PASSED (the rule of the risk register). */
async function loadProvenRequirements(projectId: string): Promise<Set<string>> {
  const rows = await prisma.$queryRaw<Array<{ requirementId: string }>>`
    SELECT DISTINCT latest."requirementId"
    FROM (
      SELECT DISTINCT ON (tc."id") tc."requirementId", e."status"
      FROM "TestCase" tc
      JOIN "TestExecution" e ON e."testCaseId" = tc."id"
      WHERE tc."projectId" = ${projectId} AND tc."requirementId" IS NOT NULL AND e."status" IN ('PASSED', 'FAILED')
      ORDER BY tc."id", COALESCE(e."executedAt", e."updatedAt") DESC, e."id"
    ) latest
    WHERE latest."status" = 'PASSED'`;
  return new Set(rows.map((row) => row.requirementId));
}

async function loadRisks(projectId: string): Promise<GateRisk[]> {
  const [risks, proven] = await Promise.all([
    prisma.risk.findMany({
      where: { requirement: { projectId } },
      select: {
        title: true, level: true, impact: true, riskScore: true, status: true,
        residualProbability: true, residualImpact: true, requirementId: true,
      },
      orderBy: [{ riskScore: 'desc' }, { createdAt: 'asc' }],
    }),
    loadProvenRequirements(projectId),
  ]);
  return risks.map(({ requirementId, ...risk }) => ({ ...risk, hasPassingTest: proven.has(requirementId) }));
}

const countCoveredRequirements = (projectId: string) =>
  prisma.requirement.count({
    where: {
      projectId,
      testCases: { some: {}, none: { defects: { some: { status: ACTIVE, severity: 'CRITICAL' } } } },
    },
  });

export async function loadGateSnapshot(projectId: string): Promise<GateSnapshot> {
  const [total, covered, defects, risks, totalTestCases, latestResults] = await Promise.all([
    prisma.requirement.count({ where: { projectId } }),
    countCoveredRequirements(projectId),
    prisma.defect.groupBy({ by: ['severity'], where: { projectId, status: ACTIVE }, _count: { _all: true } }),
    loadRisks(projectId),
    prisma.testCase.count({ where: { projectId } }),
    loadLatestResults(projectId),
  ]);
  const defectsOf = (severity: string) => defects.find((group) => group.severity === severity)?._count._all ?? 0;
  return {
    requirements: { total, covered },
    activeDefects: { critical: defectsOf('CRITICAL'), high: defectsOf('HIGH') },
    risks,
    totalTestCases,
    latestResults,
  };
}
