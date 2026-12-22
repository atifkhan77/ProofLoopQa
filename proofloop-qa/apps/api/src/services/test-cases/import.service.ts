import { randomUUID } from 'node:crypto';
import { Prisma } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { nextSequentialId } from '../../utils/sequence';
import { recordAudit } from '../audit.service';
import { readDrafts, validateDrafts, type ImportContext, type ImportError, type ImportRow } from './csv-format';
import { TestCaseError } from './errors';
import { numberSteps } from './test-case.service';

async function loadContext(projectId: string): Promise<ImportContext> {
  const [testCases, requirements] = await Promise.all([
    prisma.testCase.findMany({ where: { projectId }, select: { tcId: true } }),
    prisma.requirement.findMany({ where: { projectId }, select: { id: true, reqId: true } }),
  ]);
  return {
    existingTcIds: new Set(testCases.map(({ tcId }) => tcId)),
    requirements: new Map(requirements.map(({ id, reqId }) => [reqId.toUpperCase(), id])),
  };
}

/** Fills blank IDs with the next free TC numbers, counting both stored IDs and IDs in the file. */
export function assignIds(rows: readonly ImportRow[], existing: Iterable<string>): ImportRow[] {
  const first = nextSequentialId('TC', [...existing, ...rows.map(({ data }) => data.tcId)]);
  let last: string | null = null;
  return rows.map((row) => {
    if (row.data.tcId) return row;
    last = last ? nextSequentialId('TC', [last]) : first;
    return { ...row, data: { ...row.data, tcId: last } };
  });
}

async function insertRows(user: AuthUser, projectId: string, rows: readonly ImportRow[]): Promise<void> {
  const now = Date.now();
  const records = rows.map(({ data }) => ({ id: randomUUID(), data }));
  await prisma.$transaction(
    async (tx) => {
      await tx.testCase.createMany({
        data: records.map(({ id, data: { steps: _steps, ...fields } }, index) => ({
          ...fields,
          id,
          projectId,
          description: fields.description || null,
          preconditions: fields.preconditions || null,
          testData: fields.testData || null,
          requirementId: fields.requirementId || null,
          createdAt: new Date(now - index), // the newest-first list then shows the order of the file
        })),
      });
      await tx.testStep.createMany({
        data: records.flatMap(({ id, data }) => numberSteps(data.steps ?? []).map((step) => ({ ...step, testCaseId: id }))),
      });
      await recordAudit(
        user,
        { action: 'test_case.imported', entityType: 'Project', entityId: projectId, projectId, details: { count: rows.length, tcIds: records.map(({ data }) => data.tcId) } },
        tx,
      );
    },
    { timeout: 20_000 },
  );
}

const toPreview = ({ line, data }: ImportRow) => ({
  line,
  tcId: data.tcId,
  title: data.title,
  priority: data.priority,
  testType: data.testType,
  automationStatus: data.automationStatus,
  tags: data.tags ?? [],
  stepCount: data.steps?.length ?? 0,
});

const isWriteConflict = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2003'].includes(error.code);

/** With `dryRun` only reports. Otherwise creates every test case of the file, or none of them. */
export async function importCsv(user: AuthUser, projectId: string, csv: string, dryRun: boolean) {
  const context = await loadContext(projectId);
  const file = readDrafts(csv);
  const checked = validateDrafts(file.drafts, context);
  const errors: ImportError[] = [...file.errors, ...checked.errors].sort((a, b) => a.line - b.line);
  const rows = assignIds(checked.rows, context.existingTcIds);
  const report = { total: file.drafts.length, valid: rows.length, errors, rows: rows.map(toPreview) };

  if (dryRun) return { ...report, created: 0 };
  if (errors.length) throw new TestCaseError(400, 'The file has errors. Nothing was imported.', { report: { ...report, created: 0 } });
  try {
    await insertRows(user, projectId, rows);
  } catch (error) {
    if (!isWriteConflict(error)) throw error;
    throw new TestCaseError(409, 'The project changed during the import. Nothing was imported. Preview the file again.');
  }
  return { ...report, created: rows.length };
}
