import { Prisma } from '@proofloop/prisma';
import { prisma } from '../../db';
import { DEFECT_SEVERITIES, DEFECT_STATUSES, type DefectFilters, type ListDefectsQuery } from '../../validations/defect.validation';
import { createdAtRange } from './ageing';

export const personSelect = { select: { id: true, firstName: true, lastName: true } } as const;
const people = { assignee: personSelect, reporter: personSelect } as const;

const idOrNone = (value: string | undefined) => (value === 'none' ? null : value);

export function buildDefectWhere(projectId: string, filters: DefectFilters, now: Date): Prisma.DefectWhereInput {
  return {
    projectId,
    status: filters.status && { in: filters.status },
    severity: filters.severity && { in: filters.severity },
    assigneeId: idOrNone(filters.assigneeId),
    testCaseId: idOrNone(filters.testCaseId),
    reporterId: filters.reporterId,
    createdAt: filters.age && createdAtRange(filters.age, now),
    ...(filters.q
      ? { OR: [{ bugId: { contains: filters.q, mode: 'insensitive' } }, { title: { contains: filters.q, mode: 'insensitive' } }] }
      : {}),
  };
}

export interface RankSlice {
  value: string;
  skip: number;
  take?: number;
}

/**
 * Severity and status are text columns, so ORDER BY would sort them alphabetically (LOW before
 * MEDIUM). Given the row count per value in rank order, returns which part of each group makes up
 * the requested page.
 */
export function planRankedPage(groups: ReadonlyArray<{ value: string; count: number }>, offset: number, limit?: number): RankSlice[] {
  const slices: RankSlice[] = [];
  let skip = offset;
  let remaining = limit ?? Infinity;
  for (const { value, count } of groups) {
    const take = Math.min(Math.max(0, count - skip), remaining);
    if (take > 0) slices.push({ value, skip, take });
    skip = Math.max(0, skip - count);
    remaining -= take;
  }
  return slices;
}

const RANKS = { severity: DEFECT_SEVERITIES, status: DEFECT_STATUSES } as const;
const newestFirst = [{ createdAt: 'desc' }, { id: 'desc' }] satisfies Prisma.DefectOrderByWithRelationInput[];

async function countByRank(field: 'severity' | 'status', where: Prisma.DefectWhereInput) {
  const rows =
    field === 'severity'
      ? (await prisma.defect.groupBy({ by: ['severity'], where, _count: { _all: true } })).map((r) => ({ value: r.severity, count: r._count._all }))
      : (await prisma.defect.groupBy({ by: ['status'], where, _count: { _all: true } })).map((r) => ({ value: r.status, count: r._count._all }));
  const rank = (value: string) => {
    const index = (RANKS[field] as readonly string[]).indexOf(value);
    return index === -1 ? Infinity : index;
  };
  return rows.sort((a, b) => (rank(a.value) < rank(b.value) ? -1 : 1));
}

/** A few KB per analysed defect; lists only need the summary in `rootCauseHypothesis`. */
const listOmit = { rootCauseAnalysis: true } as const;

async function findRanked(field: 'severity' | 'status', where: Prisma.DefectWhereInput, page: ListDefectsQuery) {
  const groups = await countByRank(field, where);
  if (page.order === 'desc') groups.reverse();
  const parts = await Promise.all(
    planRankedPage(groups, page.offset, page.limit).map(({ value, skip, take }) =>
      prisma.defect.findMany({ where: { AND: [where, { [field]: value }] }, include: people, omit: listOmit, orderBy: newestFirst, skip, take }),
    ),
  );
  return parts.flat();
}

/** Without `limit` the full list is returned (backward compatible, PERF-03). */
export async function findDefects(projectId: string, page: ListDefectsQuery) {
  const where = buildDefectWhere(projectId, page, new Date());
  const query = page.limit === undefined ? { ...page, offset: 0 } : page;
  const items =
    query.sort === 'severity' || query.sort === 'status'
      ? findRanked(query.sort, where, query)
      : prisma.defect.findMany({
          where,
          include: people,
          omit: listOmit,
          orderBy: [{ [query.sort]: query.order }, { id: query.order }],
          skip: query.offset,
          take: query.limit,
        });
  const [total, defects] = await Promise.all([prisma.defect.count({ where }), items]);
  return { total, defects };
}

const EXPORT_BATCH = 500;

/** Newest first, in batches, so that a large project is never held in memory at once. */
export async function* defectBatches(projectId: string, filters: DefectFilters) {
  const where = buildDefectWhere(projectId, filters, new Date());
  let after: string | undefined;
  for (;;) {
    const batch = await prisma.defect.findMany({
      where,
      include: { ...people, testCase: { select: { tcId: true } } },
      orderBy: newestFirst,
      take: EXPORT_BATCH,
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
    });
    yield batch;
    if (batch.length < EXPORT_BATCH) return;
    after = batch[batch.length - 1].id;
  }
}
