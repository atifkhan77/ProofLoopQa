import { randomUUID } from 'node:crypto';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { createWithSequentialId, nextSequentialId } from '../../utils/sequence';
import { recordAudit } from '../audit.service';
import { techniqueTag, type DraftContent, type DraftSource } from './types';

interface SaveTarget {
  id: string;
  reqId: string;
  projectId: string;
}

const PREFIX = 'TC';
const SOURCE_TAG: Record<DraftSource, string> = { AI: 'ai-generated', TEMPLATE: 'template-generated' };

/** Stores all drafts as test cases of the requirement, plus one audit entry: everything or nothing. */
export async function saveDrafts(user: AuthUser, target: SaveTarget, drafts: DraftContent[], source: DraftSource) {
  const { projectId, id: requirementId } = target;
  const listIds = async () => (await prisma.testCase.findMany({ where: { projectId }, select: { tcId: true } })).map((row) => row.tcId);

  return createWithSequentialId(PREFIX, listIds, (firstId) => {
    const rows = drafts.map((draft, index) => ({
      id: randomUUID(),
      tcId: index === 0 ? firstId : nextSequentialId(PREFIX, [firstId], index - 1),
      draft,
    }));
    return prisma.$transaction(async (tx) => {
      await tx.testCase.createMany({
        data: rows.map(({ id, tcId, draft }) => ({
          id,
          tcId,
          title: draft.title,
          description: draft.description || null,
          preconditions: draft.preconditions || null,
          priority: draft.priority,
          testType: draft.testType,
          automationStatus: 'MANUAL',
          tags: [SOURCE_TAG[source], techniqueTag(draft.technique)],
          projectId,
          requirementId,
        })),
      });
      await tx.testStep.createMany({
        data: rows.flatMap(({ id, draft }) =>
          draft.steps.map(({ action, expectedResult }, index) => ({ testCaseId: id, stepNumber: index + 1, action, expectedResult })),
        ),
      });
      await recordAudit(
        user,
        {
          action: 'test_case.drafts_saved',
          entityType: 'Requirement',
          entityId: requirementId,
          projectId,
          details: { reqId: target.reqId, source, testCases: rows.map(({ id, tcId }) => ({ id, tcId })) },
        },
        tx,
      );
      const saved = await tx.testCase.findMany({
        where: { id: { in: rows.map((row) => row.id) } },
        include: { steps: { orderBy: { stepNumber: 'asc' } } },
      });
      // Same order as the drafts. Sorting by tcId would put TC-1000 before TC-999.
      return rows.flatMap((row) => saved.find((testCase) => testCase.id === row.id) ?? []);
    });
  });
}
