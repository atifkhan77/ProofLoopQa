import { Prisma } from '@proofloop/prisma';
import { prisma } from '../../db';
import { AGE_BUCKETS, createdAtRange } from '../defects/ageing';
import type { TestCaseRow } from './automation';
import type { RequirementRow } from './coverage';
import type { ActiveDefectRow, DefectFlow } from './defects';
import type { ExecutionRow, Source } from './execution';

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

/** Every requirement with its test cases, their latest conclusive result in the window, and active critical defects. */
export const loadRequirements = (scope: Scope, window: Window): Promise<RequirementRow[]> =>
  prisma.$queryRaw<RequirementRow[]>`
    WITH latest AS (
      SELECT DISTINCT ON (e."testCaseId") e."testCaseId", e."status"
      FROM "TestExecution" e
      JOIN "TestCycle" c ON c."id" = e."testCycleId"
      WHERE c."projectId" = ${scope.projectId} AND e."status" <> 'PENDING' AND ${within(RESULT_AT, window)}
        ${scope.testCycleId ? Prisma.sql`AND c."id" = ${scope.testCycleId}` : Prisma.empty}
      ORDER BY e."testCaseId", ${RESULT_AT} DESC, e."id"
    ), critical AS (
      SELECT "testCaseId", COUNT(*) AS "count" FROM "Defect"
      WHERE "projectId" = ${scope.projectId} AND "severity" = 'CRITICAL' AND "status" <> 'CLOSED' AND "testCaseId" IS NOT NULL
      GROUP BY "testCaseId"
    )
    SELECT r."id", r."reqId", r."title", r."priority", m."name" AS "moduleName",
      COUNT(tc."id")::int AS "testCaseCount",
      (COUNT(*) FILTER (WHERE l."status" IN ('PASSED', 'FAILED')))::int AS "executedCaseCount",
      (COUNT(*) FILTER (WHERE l."status" = 'PASSED'))::int AS "passedCaseCount",
      COALESCE(SUM(d."count"), 0)::int AS "criticalBugsCount"
    FROM "Requirement" r
    JOIN "Module" m ON m."id" = r."moduleId"
    LEFT JOIN "TestCase" tc ON tc."requirementId" = r."id"
    LEFT JOIN latest l ON l."testCaseId" = tc."id"
    LEFT JOIN critical d ON d."testCaseId" = tc."id"
    WHERE r."projectId" = ${scope.projectId} ${inModule(scope)}
    GROUP BY r."id", m."name"
    ORDER BY m."name", r."reqId"`;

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

export const loadTestCycles = (projectId: string) =>
  prisma.testCycle.findMany({
    where: { projectId },
    select: { id: true, cycleId: true, name: true, status: true },
    orderBy: { createdAt: 'desc' },
  });
