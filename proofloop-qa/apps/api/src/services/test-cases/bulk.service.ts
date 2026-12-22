import { Prisma } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { MAX_TAGS, type BulkTestCaseInput } from '../../validations/test-case.validation';
import { recordAudit } from '../audit.service';
import { TestCaseError } from './errors';

type Row = { id: string; tcId: string; tags: string[] };
type TagInput = Extract<BulkTestCaseInput, { tags: string[] }>;

/** New tag list per row; rows whose tags stay the same are left out. */
export function planTagChanges(rows: readonly Row[], { action, tags }: Pick<TagInput, 'action' | 'tags'>): Row[] {
  return rows.flatMap((row) => {
    const next = action === 'addTags' ? [...new Set([...row.tags, ...tags])] : row.tags.filter((tag) => !tags.includes(tag));
    return next.length === row.tags.length ? [] : [{ ...row, tags: next }];
  });
}

async function changeTags(tx: Prisma.TransactionClient, rows: readonly Row[], input: TagInput): Promise<void> {
  const planned = planTagChanges(rows, input);
  const full = planned.find((row) => input.action === 'addTags' && row.tags.length > MAX_TAGS);
  if (full) throw new TestCaseError(400, `${full.tcId} would have more than ${MAX_TAGS} tags. Nothing was changed.`);
  const byResult = new Map<string, Row[]>();
  for (const row of planned) {
    const key = JSON.stringify(row.tags);
    byResult.set(key, [...(byResult.get(key) ?? []), row]);
  }
  for (const group of byResult.values()) {
    await tx.testCase.updateMany({ where: { id: { in: group.map(({ id }) => id) } }, data: { tags: group[0].tags } });
  }
}

async function apply(tx: Prisma.TransactionClient, rows: readonly Row[], input: BulkTestCaseInput): Promise<void> {
  const where = { id: { in: rows.map(({ id }) => id) } };
  switch (input.action) {
    case 'setPriority':
      await tx.testCase.updateMany({ where, data: { priority: input.priority } });
      return;
    case 'setAutomationStatus':
      await tx.testCase.updateMany({ where, data: { automationStatus: input.automationStatus } });
      return;
    case 'delete':
      await tx.testCase.deleteMany({ where });
      return;
    default:
      await changeTags(tx, rows, input);
  }
}

/** All or nothing: one unknown or foreign ID rejects the whole request. */
export async function bulkChange(user: AuthUser, projectId: string, input: BulkTestCaseInput): Promise<{ count: number }> {
  const { ids, ...change } = input;
  return prisma.$transaction(
    async (tx) => {
      // Locked so concurrent tag changes are not lost; ordered so two bulk requests cannot deadlock.
      const rows = await tx.$queryRaw<Row[]>`
        SELECT id, "tcId", tags FROM "TestCase"
        WHERE id IN (${Prisma.join(ids)}) AND "projectId" = ${projectId}
        ORDER BY id FOR UPDATE`;
      if (rows.length !== ids.length) {
        throw new TestCaseError(404, 'Some of the selected test cases no longer exist in this project. Nothing was changed.');
      }
      await apply(tx, rows, input);
      for (const row of rows) {
        await recordAudit(
          user,
          {
            action: input.action === 'delete' ? 'test_case.deleted' : 'test_case.updated',
            entityType: 'TestCase',
            entityId: row.id,
            projectId,
            details: { tcId: row.tcId, bulk: change },
          },
          tx,
        );
      }
      return { count: rows.length };
    },
    { timeout: 20_000 },
  );
}
