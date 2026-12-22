import { Prisma } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { ListTestCasesQuery, TestCaseFilter } from '../../validations/test-case.validation';
import { exportTestCasesCsv } from './csv-format';
import { sortKeys, type SortKey } from './sort';

const requirementSelect = { select: { reqId: true, title: true } } as const;

const listInclude = {
  requirement: requirementSelect,
  _count: { select: { steps: true, testExecutions: true, generatedScripts: true, defects: true } },
} as const;

type ListRow = Prisma.TestCaseGetPayload<{ include: typeof listInclude }>;

/** `usage` = what a delete removes (executions, scripts) or unlinks (defects). */
export function withUsage<T extends { _count: ListRow['_count'] }>({ _count, ...row }: T) {
  const { steps, testExecutions, generatedScripts, defects } = _count;
  return { ...row, _count: { steps }, usage: { executions: testExecutions, scripts: generatedScripts, defects } };
}

export function buildWhere(projectId: string, filter: TestCaseFilter): Prisma.TestCaseWhereInput {
  const contains = filter.q ? { contains: filter.q, mode: 'insensitive' as const } : undefined;
  return {
    projectId,
    priority: filter.priority,
    testType: filter.testType,
    automationStatus: filter.automationStatus,
    requirementId: filter.requirementId === 'none' ? null : filter.requirementId || undefined,
    tags: filter.tag ? { has: filter.tag } : undefined,
    OR: contains ? [{ tcId: contains }, { title: contains }, { description: contains }] : undefined,
  };
}

/**
 * Priority has a meaning (HIGH > MEDIUM > LOW) and IDs count naturally (TC-2 before TC-10), which
 * SQL text order gets wrong. These two sorts order light-weight keys here and then load one page.
 */
async function listByKey(where: Prisma.TestCaseWhereInput, query: ListTestCasesQuery, key: SortKey): Promise<ListRow[]> {
  const keys = await prisma.testCase.findMany({ where, select: { id: true, tcId: true, priority: true } });
  const end = query.limit === undefined ? undefined : query.offset + query.limit;
  const ids = sortKeys(keys, key, query.order).slice(query.limit === undefined ? 0 : query.offset, end).map(({ id }) => id);
  const rows = await prisma.testCase.findMany({
    where: query.limit === undefined ? where : { id: { in: ids } },
    include: listInclude,
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

export async function listTestCases(projectId: string, query: ListTestCasesQuery) {
  const where = buildWhere(projectId, query);
  const { sort, order, limit, offset } = query;
  const loadRows = () =>
    sort === 'tcId' || sort === 'priority'
      ? listByKey(where, query, sort)
      : prisma.testCase.findMany({
          where,
          include: listInclude,
          orderBy: [{ [sort]: order }, { id: order }],
          ...(limit === undefined ? {} : { take: limit, skip: offset }),
        });
  const [rows, total] = await Promise.all([loadRows(), limit === undefined ? null : prisma.testCase.count({ where })]);
  return { rows: rows.map(withUsage), total };
}

/** Distinct tags of a project with the number of test cases using them, in alphabetical order. */
export async function listTags(projectId: string) {
  const rows = await prisma.testCase.findMany({ where: { projectId, NOT: { tags: { isEmpty: true } } }, select: { tags: true } });
  const counts = new Map<string, number>();
  for (const tag of rows.flatMap((row) => row.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => a.tag.localeCompare(b.tag));
}

export async function exportCsv(projectId: string, filter: TestCaseFilter): Promise<string> {
  const testCases = await prisma.testCase.findMany({
    where: buildWhere(projectId, filter),
    include: { requirement: { select: { reqId: true } }, steps: { orderBy: { stepNumber: 'asc' } } },
  });
  return exportTestCasesCsv(sortKeys(testCases, 'tcId', 'asc'));
}
