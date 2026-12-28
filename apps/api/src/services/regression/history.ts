import { prisma } from '../../db';
import { toAutomationHistory, WINDOW, type AutomationRow, type HistoryPoint } from './stability';

/** Bounds the JSON that one request unpacks. */
export const MAX_AUTOMATION_RUNS = 200;

type CycleRow = Pick<HistoryPoint, 'status' | 'at' | 'label'> & { testCaseId: string };

/** Latest PASSED/FAILED results per test case. BLOCKED and SKIPPED say nothing about the behaviour under test. */
const loadCycleResults = (projectId: string) =>
  prisma.$queryRaw<CycleRow[]>`
    SELECT "testCaseId", "status", "at", "label"
    FROM (
      SELECT e."testCaseId", e."status", COALESCE(e."executedAt", e."updatedAt") AS "at", c."cycleId" AS "label",
        ROW_NUMBER() OVER (PARTITION BY e."testCaseId" ORDER BY COALESCE(e."executedAt", e."updatedAt") DESC, e."id") AS position
      FROM "TestExecution" e
      JOIN "TestCycle" c ON c."id" = e."testCycleId"
      WHERE c."projectId" = ${projectId} AND e."status" IN ('PASSED', 'FAILED')
    ) ranked
    WHERE position <= ${WINDOW}`;

/**
 * Automation results have no link to a test case except GeneratedScript.fileName, which the worker
 * reports as "generated/<fileName>" (apps/worker/src/sandbox/sandbox.ts). Only that exact match
 * within the same automation project counts, and only for runs newer than the script, so a file name
 * that was used by an earlier script is not mixed in. Tests of a cloned repository are never
 * attributed to a test case.
 */
const loadAutomationRows = (projectId: string) =>
  prisma.$queryRaw<AutomationRow[]>`
    WITH runs AS (
      SELECT x."id", x."runId", x."automationProjectId", x."createdAt", COALESCE(x."endTime", x."createdAt") AS "at",
        CASE WHEN jsonb_typeof(x."results") = 'array' THEN x."results" ELSE '[]'::jsonb END AS "results"
      FROM "AutomationExecution" x
      JOIN "AutomationProject" p ON p."id" = x."automationProjectId"
      WHERE p."projectId" = ${projectId} AND x."status" IN ('PASSED', 'FAILED')
      ORDER BY x."createdAt" DESC, x."id"
      LIMIT ${MAX_AUTOMATION_RUNS}
    )
    SELECT s."testCaseId", r."id" AS "runKey", r."runId", r."at", item->>'status' AS "status"
    FROM runs r
    CROSS JOIN LATERAL jsonb_array_elements(r."results") AS item
    JOIN "GeneratedScript" s
      ON s."automationProjectId" = r."automationProjectId"
      AND item->>'file' = 'generated/' || s."fileName"
      AND s."createdAt" <= r."createdAt"
    WHERE item->>'status' IS NOT NULL`;

export interface ProjectHistory {
  /** PASSED/FAILED results per test case ID, unordered. */
  byTestCase: Map<string, HistoryPoint[]>;
  /** How many of the results came from automation runs. */
  automationResults: number;
}

export async function loadHistory(projectId: string): Promise<ProjectHistory> {
  const [cycleRows, automationRows] = await Promise.all([loadCycleResults(projectId), loadAutomationRows(projectId)]);
  const automation = toAutomationHistory(automationRows);
  const byTestCase = new Map<string, HistoryPoint[]>();
  const add = (testCaseId: string, point: HistoryPoint) => {
    const points = byTestCase.get(testCaseId);
    if (points) points.push(point);
    else byTestCase.set(testCaseId, [point]);
  };
  for (const { testCaseId, ...point } of cycleRows) add(testCaseId, { ...point, source: 'CYCLE' });
  for (const { testCaseId, point } of automation) add(testCaseId, point);
  return { byTestCase, automationResults: automation.length };
}
