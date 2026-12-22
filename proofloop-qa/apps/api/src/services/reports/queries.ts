import { Prisma } from '@proofloop/prisma';
import { prisma } from '../../db';
import { AGE_BUCKETS, createdAtRange } from '../defects/ageing';
import { loadRisksForAnalysis } from '../risks/risk.service';
import type { AnalysedRisk } from '../risks/summary';
import type { TestCaseRow } from './automation';
import type { CoverageCounts, RequirementRow } from './coverage';
import type { ActiveDefectRow, DefectFlow } from './defects';
import type { ExecutionRow, LatestCounts, Source } from './execution';

/** Lists longer than this are cut and marked as cut. Counts and rates are computed by the database over all rows. */
export const ROW_LIMIT = 5000;
/** Test cycles offered as a filter, newest first. */
const CYCLE_LIMIT = 200;

export interface Scope {
  projectId: string;
  moduleId?: string;
  testCycleId?: string;
}

/** Half-open: start inclusive, end exclusive. */
export interface Window {
  start: Date;
  end: Date;
}

// Columns are "timestamp without time zone" in UTC. Casting the text drops the trailing Z, whereas a
// Date parameter would be compared in the time zone of the database session.
const instant = (date: Date) => Prisma.sql`${date.toISOString()}::text::timestamp`;
const instants = (dates: readonly Date[]) => Prisma.sql`${dates.map((date) => date.toISOString())}::text[]::timestamp[]`;
const within = (at: Prisma.Sql, { start, end }: Window) => Prisma.sql`${at} >= ${instant(start)} AND ${at} < ${instant(end)}`;

/** Condition on a requirement aliased `r`. */
const inModule = ({ moduleId }: Scope) => (moduleId ? Prisma.sql`AND r."moduleId" = ${moduleId}` : Prisma.empty);

/** Time of a manual result: the rule of the release gate and the traceability matrix. */
const RESULT_AT = Prisma.sql`COALESCE(e."executedAt", e."updatedAt")`;
/** 0-based index of the day that contains `at`. */
const dayOf = (at: Prisma.Sql, bounds: readonly Date[]) => Prisma.sql`(width_bucket(${at}, ${instants(bounds)}) - 1)::int`;

const whole = (bounds: readonly Date[]): Window => ({ start: bounds[0], end: bounds[bounds.length - 1] });

type Counts = Partial<Omit<ExecutionRow, 'source' | 'day'>> & { day: number };
const toRow = (source: Source, counts: Counts): ExecutionRow => ({
  source, passed: 0, failed: 0, blocked: 0, skipped: 0, passedRuns: 0, failedRuns: 0, ...counts,
});

async function manualRows(scope: Scope, bounds: readonly Date[]): Promise<ExecutionRow[]> {
  const rows = await prisma.$queryRaw<Counts[]>`
    SELECT ${dayOf(RESULT_AT, bounds)} AS "day",
      (COUNT(*) FILTER (WHERE e."status" = 'PASSED'))::int AS "passed",
      (COUNT(*) FILTER (WHERE e."status" = 'FAILED'))::int AS "failed",
      (COUNT(*) FILTER (WHERE e."status" = 'BLOCKED'))::int AS "blocked",
      (COUNT(*) FILTER (WHERE e."status" = 'SKIPPED'))::int AS "skipped"
    FROM "TestExecution" e
    JOIN "TestCycle" c ON c."id" = e."testCycleId"
    JOIN "TestCase" tc ON tc."id" = e."testCaseId"
    LEFT JOIN "Requirement" r ON r."id" = tc."requirementId"
    WHERE c."projectId" = ${scope.projectId} AND e."status" <> 'PENDING' AND ${within(RESULT_AT, whole(bounds))}
      ${inModule(scope)} ${scope.testCycleId ? Prisma.sql`AND c."id" = ${scope.testCycleId}` : Prisma.empty}
    GROUP BY 1`;
  return rows.map((row) => toRow('manual', row));
}

async function automationRows(projectId: string, bounds: readonly Date[]): Promise<ExecutionRow[]> {
  const at = Prisma.sql`COALESCE(e."endTime", e."createdAt")`;
  const rows = await prisma.$queryRaw<Counts[]>`
    SELECT ${dayOf(at, bounds)} AS "day",
      SUM(e."passedCount")::int AS "passed", SUM(e."failedCount")::int AS "failed", SUM(e."skippedCount")::int AS "skipped",
      (COUNT(*) FILTER (WHERE e."status" = 'PASSED'))::int AS "passedRuns",
      (COUNT(*) FILTER (WHERE e."status" = 'FAILED'))::int AS "failedRuns"
    FROM "AutomationExecution" e
    JOIN "AutomationProject" p ON p."id" = e."automationProjectId"
    WHERE p."projectId" = ${projectId} AND e."status" IN ('PASSED', 'FAILED') AND ${within(at, whole(bounds))}
    GROUP BY 1`;
  return rows.map((row) => toRow('automation', row));
}

async function apiRows(projectId: string, bounds: readonly Date[]): Promise<ExecutionRow[]> {
  const at = Prisma.sql`e."createdAt"`;
  const rows = await prisma.$queryRaw<Array<Counts & { source: Source }>>`
    SELECT ${dayOf(at, bounds)} AS "day",
      CASE WHEN e."collectionRunId" IS NULL THEN 'apiAdhoc' ELSE 'apiCollection' END AS "source",
      (COUNT(*) FILTER (WHERE e."status" = 'PASSED'))::int AS "passed",
      (COUNT(*) FILTER (WHERE e."status" = 'FAILED'))::int AS "failed"
    FROM "ApiExecution" e
    JOIN "ApiRequest" q ON q."id" = e."requestId"
    JOIN "ApiCollection" c ON c."id" = q."collectionId"
    WHERE c."projectId" = ${projectId} AND ${within(at, whole(bounds))}
    GROUP BY 1, 2`;
  return rows.map(({ source, ...row }) => toRow(source, row));
}

/** Results per day and source between the first and the last boundary. */
export async function loadExecutions(scope: Scope, bounds: readonly Date[]): Promise<ExecutionRow[]> {
  const isFiltered = Boolean(scope.moduleId || scope.testCycleId);
  const rows = await Promise.all([
    manualRows(scope, bounds),
    ...(isFiltered ? [] : [automationRows(scope.projectId, bounds), apiRows(scope.projectId, bounds)]),
  ]);
  return rows.flat();
}

/** Latest manual result of each test case in the window, the rule of the release gate (quality-gate/snapshot.ts). */
const latestResults = ({ projectId, testCycleId }: Scope, window: Window) => Prisma.sql`
  SELECT DISTINCT ON (e."testCaseId") e."testCaseId", e."status"
  FROM "TestExecution" e
  JOIN "TestCycle" c ON c."id" = e."testCycleId"
  WHERE c."projectId" = ${projectId} AND e."status" <> 'PENDING' AND ${within(RESULT_AT, window)}
    ${testCycleId ? Prisma.sql`AND c."id" = ${testCycleId}` : Prisma.empty}
  ORDER BY e."testCaseId", ${RESULT_AT} DESC, e."id"`;

export async function loadLatestCounts(scope: Scope, window: Window): Promise<LatestCounts> {
  const [counts] = await prisma.$queryRaw<LatestCounts[]>`
    SELECT
      (COUNT(*) FILTER (WHERE l."status" = 'PASSED'))::int AS "passed",
      (COUNT(*) FILTER (WHERE l."status" = 'FAILED'))::int AS "failed",
      (COUNT(*) FILTER (WHERE l."status" = 'BLOCKED'))::int AS "blocked",
      (COUNT(*) FILTER (WHERE l."status" = 'SKIPPED'))::int AS "skipped"
    FROM (${latestResults(scope, window)}) l
    JOIN "TestCase" tc ON tc."id" = l."testCaseId"
    LEFT JOIN "Requirement" r ON r."id" = tc."requirementId"
    WHERE TRUE ${inModule(scope)}`;
  return counts;
}

/** Every requirement with its test cases, their latest result in the window, and active critical defects. */
const requirementRows = (scope: Scope, window: Window) => Prisma.sql`
  SELECT r."id", r."reqId", r."title", r."priority", m."name" AS "moduleName",
    COUNT(tc."id")::int AS "testCaseCount",
    (COUNT(*) FILTER (WHERE l."status" IN ('PASSED', 'FAILED')))::int AS "executedCaseCount",
    (COUNT(*) FILTER (WHERE l."status" = 'PASSED'))::int AS "passedCaseCount",
    COALESCE(SUM(d."count"), 0)::int AS "criticalBugsCount"
  FROM "Requirement" r
  JOIN "Module" m ON m."id" = r."moduleId"
  LEFT JOIN "TestCase" tc ON tc."requirementId" = r."id"
  LEFT JOIN (${latestResults(scope, window)}) l ON l."testCaseId" = tc."id"
  LEFT JOIN (
    SELECT "testCaseId", COUNT(*) AS "count" FROM "Defect"
    WHERE "projectId" = ${scope.projectId} AND "severity" = 'CRITICAL' AND "status" <> 'CLOSED' AND "testCaseId" IS NOT NULL
    GROUP BY "testCaseId"
  ) d ON d."testCaseId" = tc."id"
  WHERE r."projectId" = ${scope.projectId} ${inModule(scope)}
  GROUP BY r."id", m."name"`;

export const loadRequirements = (scope: Scope, window: Window): Promise<RequirementRow[]> =>
  prisma.$queryRaw<RequirementRow[]>`${requirementRows(scope, window)} ORDER BY m."name", r."reqId", r."id" LIMIT ${ROW_LIMIT}::int`;

export async function loadCoverageCounts(scope: Scope, window: Window): Promise<CoverageCounts> {
  const [counts] = await prisma.$queryRaw<CoverageCounts[]>`
    SELECT COUNT(*)::int AS "total",
      (COUNT(*) FILTER (WHERE q."testCaseCount" > 0))::int AS "linked",
      (COUNT(*) FILTER (WHERE q."executedCaseCount" > 0))::int AS "executed",
      (COUNT(*) FILTER (WHERE q."executedCaseCount" > 0 AND q."passedCaseCount" = q."executedCaseCount"))::int AS "passing",
      (COUNT(*) FILTER (WHERE q."testCaseCount" > 0 AND q."criticalBugsCount" = 0))::int AS "covered"
    FROM (${requirementRows(scope, window)}) q`;
  return counts;
}

/** Age boundaries, oldest first. createdAtRange excludes its start; one millisecond is the column's resolution. */
const ageBounds = (now: Date) =>
  AGE_BUCKETS.flatMap(({ key }) => createdAtRange(key, now).gt ?? [])
    .map((date) => new Date(date.getTime() + 1))
    .reverse();

export const loadActiveDefects = (scope: Scope, now: Date): Promise<ActiveDefectRow[]> =>
  prisma.$queryRaw<ActiveDefectRow[]>`
    SELECT r."moduleId", d."severity",
      (${AGE_BUCKETS.length - 1}::int - width_bucket(d."createdAt", ${instants(ageBounds(now))}))::int AS "age",
      COUNT(*)::int AS "count"
    FROM "Defect" d
    LEFT JOIN "TestCase" tc ON tc."id" = d."testCaseId"
    LEFT JOIN "Requirement" r ON r."id" = tc."requirementId"
    WHERE d."projectId" = ${scope.projectId} AND d."status" <> 'CLOSED' ${inModule(scope)}
    GROUP BY 1, 2, 3`;

export async function loadDefectFlow(scope: Scope, current: Window, previous: Window): Promise<DefectFlow> {
  const opened = Prisma.sql`d."createdAt"`;
  const closed = Prisma.sql`d."closedAt"`;
  const isClosed = Prisma.sql`d."status" = 'CLOSED'`;
  const [flow] = await prisma.$queryRaw<DefectFlow[]>`
    SELECT COUNT(*)::int AS "total",
      (COUNT(*) FILTER (WHERE ${within(opened, current)}))::int AS "opened",
      (COUNT(*) FILTER (WHERE ${within(opened, previous)}))::int AS "previousOpened",
      (COUNT(*) FILTER (WHERE ${isClosed} AND ${within(closed, current)}))::int AS "closed",
      (COUNT(*) FILTER (WHERE ${isClosed} AND ${within(closed, previous)}))::int AS "previousClosed",
      (COUNT(*) FILTER (WHERE ${isClosed} AND ${closed} IS NULL))::int AS "closedWithoutDate"
    FROM "Defect" d
    LEFT JOIN "TestCase" tc ON tc."id" = d."testCaseId"
    LEFT JOIN "Requirement" r ON r."id" = tc."requirementId"
    WHERE d."projectId" = ${scope.projectId} ${inModule(scope)}`;
  return flow;
}

export const loadTestCases = (scope: Scope): Promise<TestCaseRow[]> =>
  prisma.$queryRaw<TestCaseRow[]>`
    SELECT r."moduleId", tc."automationStatus", COUNT(*)::int AS "count"
    FROM "TestCase" tc
    LEFT JOIN "Requirement" r ON r."id" = tc."requirementId"
    WHERE tc."projectId" = ${scope.projectId} ${inModule(scope)}
    GROUP BY 1, 2`;

export const loadModules = (projectId: string) =>
  prisma.module.findMany({
    where: { projectId },
    select: { id: true, name: true, _count: { select: { requirements: true } } },
    orderBy: { name: 'asc' },
  });

const cycleFields = { id: true, cycleId: true, name: true, status: true } as const;

export async function loadTestCycles(projectId: string) {
  const cycles = await prisma.testCycle.findMany({ where: { projectId }, select: cycleFields, orderBy: { createdAt: 'desc' }, take: CYCLE_LIMIT + 1 });
  return { cycles: cycles.slice(0, CYCLE_LIMIT), isTruncated: cycles.length > CYCLE_LIMIT };
}

export const findTestCycle = (projectId: string, id: string) => prisma.testCycle.findFirst({ where: { id, projectId }, select: cycleFields });

export const countActiveCycles = (projectId: string) =>
  prisma.testCycle.count({ where: { projectId, status: { in: ['PLANNED', 'IN_PROGRESS'] } } });

/** Null when the register is too large to rank here: a ranking of a part would be wrong without saying so. */
export async function loadRisks({ projectId }: Scope): Promise<AnalysedRisk[] | null> {
  const count = await prisma.risk.count({ where: { requirement: { projectId } } });
  return count > ROW_LIMIT ? null : loadRisksForAnalysis(projectId);
}
