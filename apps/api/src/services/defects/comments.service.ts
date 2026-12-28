import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { recordAudit } from '../audit.service';
import { personSelect } from './defect-query';
import { DefectError, notFound } from './defect-error';
import { DEFECT_ENTITY, requireDefect } from './defect.service';

const withAuthor = { author: personSelect } as const;

/** Audited on the defect, so that comment changes are part of its history. The text is not copied. */
const audit = (action: string, defect: { id: string; projectId: string }, commentId: string) => ({
  action,
  entityType: DEFECT_ENTITY,
  entityId: defect.id,
  projectId: defect.projectId,
  details: { commentId },
});

/** Oldest first: a discussion is read from the top. */
export async function listComments(user: AuthUser, defectId: string, page: { limit: number; offset: number }) {
  const { id } = await requireDefect(defectId, user.organizationId);
  const [total, items] = await Promise.all([
    prisma.defectComment.count({ where: { defectId: id } }),
    prisma.defectComment.findMany({
      where: { defectId: id },
      include: withAuthor,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: page.limit,
      skip: page.offset,
    }),
  ]);
  return { total, items };
}

export async function addComment(user: AuthUser, defectId: string, body: string) {
  const defect = await requireDefect(defectId, user.organizationId);
  return prisma.$transaction(async (tx) => {
    const comment = await tx.defectComment.create({ data: { body, defectId: defect.id, authorId: user.id }, include: withAuthor });
    await recordAudit(user, audit('defect.comment_added', defect, comment.id), tx);
    return comment;
  });
}

async function requireComment(user: AuthUser, defectId: string, commentId: string) {
  const defect = await requireDefect(defectId, user.organizationId);
  const comment = await prisma.defectComment.findFirst({ where: { id: commentId, defectId: defect.id } });
  if (!comment) throw notFound('Comment');
  return { defect, comment };
}

/** Only the author: nobody, not even an ADMIN, may put words into someone else's mouth. */
export async function editComment(user: AuthUser, defectId: string, commentId: string, body: string) {
  const { defect, comment } = await requireComment(user, defectId, commentId);
  if (comment.authorId !== user.id) throw new DefectError(403, 'Only the author can edit this comment');
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.defectComment.updateMany({ where: { id: comment.id }, data: { body } });
    if (count === 0) throw notFound('Comment'); // deleted by a concurrent request
    await recordAudit(user, audit('defect.comment_edited', defect, comment.id), tx);
    return tx.defectComment.findUniqueOrThrow({ where: { id: comment.id }, include: withAuthor });
  });
}

export async function deleteComment(user: AuthUser, defectId: string, commentId: string): Promise<void> {
  const { defect, comment } = await requireComment(user, defectId, commentId);
  if (comment.authorId !== user.id && user.role !== 'ADMIN') {
    throw new DefectError(403, 'Only the author or an administrator can delete this comment');
  }
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.defectComment.deleteMany({ where: { id: comment.id } });
    if (count === 0) throw notFound('Comment');
    await recordAudit(user, audit('defect.comment_deleted', defect, comment.id), tx);
  });
}
