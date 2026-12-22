import type { Role } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { buildProjectSummaries, buildTotals } from './summary';
import type { LastRun, RequirementCount, ResultCount } from './types';

const ACTIVITY_LIMIT = 10;
/** The audit trail names people and their actions: same audience as project administration. */
const ACTIVITY_ROLES: readonly Role[] = ['ADMIN', 'QA_LEAD'];

/** Open critical and high defects per project. */
async function countOpenDefects(organizationId: string) {
  const groups = await prisma.defect.groupBy({
    by: ['projectId', 'severity'],
    where: { project: { organizationId }, status: { not: 'CLOSED' }, severity: { in: ['CRITICAL', 'HIGH'] } },
    _count: { _all: true },
  });
  return groups.map((group) => ({ projectId: group.projectId, severity: group.severity, count: group._count._all }));
}

/** Covered = has a test case, none of which has an open critical defect (rule of the quality gate and the reports). */
const countRequirements = (organizationId: string) =>
  prisma.$queryRaw<RequirementCount[]>`
    SELECT r."projectId",
      COUNT(*)::int AS "total",
      (COUNT(*) FILTER (
        WHERE EXISTS (SELECT 1 FROM "TestCase" tc WHERE tc."requirementId" = r."id")
        AND NOT EXISTS (
          SELECT 1 FROM "TestCase" tc
          JOIN "Defect" d ON d."testCaseId" = tc."id"
          WHERE tc."requirementId" = r."id" AND d."severity" = 'CRITICAL' AND d."status" <> 'CLOSED'
        )
      ))::int AS "covered"
    FROM "Requirement" r
    JOIN "Project" p ON p."id" = r."projectId"
    WHERE p."organizationId" = ${organizationId}
    GROUP BY r."projectId"`;

/** Only the latest recorded result of each test case counts (rule of the quality gate). */
const countLatestResults = (organizationId: string) =>
  prisma.$queryRaw<ResultCount[]>`
    SELECT latest."projectId",
      COUNT(*)::int AS "executed",
      (COUNT(*) FILTER (WHERE latest."status" = 'PASSED'))::int AS "passed"
    FROM (
      SELECT DISTINCT ON (e."testCaseId") c."projectId", e."status"
      FROM "TestExecution" e
      JOIN "TestCycle" c ON c."id" = e."testCycleId"
      JOIN "Project" p ON p."id" = c."projectId"
      WHERE p."organizationId" = ${organizationId} AND e."status" <> 'PENDING'
      ORDER BY e."testCaseId", COALESCE(e."executedAt", e."updatedAt") DESC, e."id"
    ) latest
    GROUP BY latest."projectId"`;

async function countActiveCycles(organizationId: string) {
  const groups = await prisma.testCycle.groupBy({
    by: ['projectId'],
    where: { project: { organizationId }, status: 'IN_PROGRESS' },
    _count: { _all: true },
  });
  return groups.map((group) => ({ projectId: group.projectId, count: group._count._all }));
}

const findLastRuns = (organizationId: string) =>
  prisma.$queryRaw<LastRun[]>`
    SELECT DISTINCT ON (a."projectId")
      a."projectId", x."id", x."runId", x."status", x."createdAt", a."name" AS "automationProject"
    FROM "AutomationExecution" x
    JOIN "AutomationProject" a ON a."id" = x."automationProjectId"
    JOIN "Project" p ON p."id" = a."projectId"
    WHERE p."organizationId" = ${organizationId}
    ORDER BY a."projectId", x."createdAt" DESC, x."id"`;

/** Newest audit entries. Null (not an empty list) for roles that may not read the audit trail. */
async function findRecentActivity(user: AuthUser) {
  if (!ACTIVITY_ROLES.includes(user.role)) return null;
  return prisma.auditLog.findMany({
    where: { organizationId: user.organizationId },
    select: {
      id: true, action: true, entityType: true, entityId: true, projectId: true, createdAt: true,
      user: { select: { id: true, firstName: true, lastName: true } },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: ACTIVITY_LIMIT,
  });
}

/** A fixed number of queries, however many projects the organization has. */
export async function getDashboardSummary(user: AuthUser) {
  const { organizationId } = user;
  const [projectRows, defects, requirements, results, activeCycles, lastRuns, recentActivity] = await Promise.all([
    prisma.project.findMany({
      where: { organizationId },
      select: { id: true, name: true, description: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    }),
    countOpenDefects(organizationId),
    countRequirements(organizationId),
    countLatestResults(organizationId),
    countActiveCycles(organizationId),
    findLastRuns(organizationId),
    findRecentActivity(user),
  ]);
  const projects = buildProjectSummaries({ projects: projectRows, defects, requirements, results, activeCycles, lastRuns });
  return { totals: buildTotals(projects), projects, recentActivity };
}
