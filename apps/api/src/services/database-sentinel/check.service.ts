import type { DatabaseCheck, Prisma } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import type { CheckInput } from '../../validations/database-sentinel.validation';
import { diffFields, recordAudit } from '../audit.service';
import { runCheck, type CheckOutcome } from './check-runner';
import { TargetError } from './errors';
import { withTargetDatabase, type TargetDatabase } from './executor';

export const MAX_CHECKS_PER_ENVIRONMENT = 100;
/** Run-all answers within this time; checks not reached are reported as skipped, not as failed. */
const RUN_ALL_BUDGET_MS = 45_000;

const CHECK_FIELDS = ['name', 'description', 'query', 'expectation', 'expected'] as const;
const runInclude = { executedBy: { select: { id: true, firstName: true, lastName: true } } } satisfies Prisma.DatabaseCheckRunInclude;
const lastRunInclude = {
  runs: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1, include: runInclude },
} satisfies Prisma.DatabaseCheckInclude;

type CheckWithRuns = Prisma.DatabaseCheckGetPayload<{ include: typeof lastRunInclude }>;
type CheckEnvironment = { id: string; projectId: string; dbConnectionString: string | null };

const toView = ({ runs, ...check }: CheckWithRuns) => ({ ...check, lastRun: runs[0] ?? null });

const auditCheck = (user: AuthUser, action: string, check: DatabaseCheck, projectId: string, details: Record<string, unknown>, tx: Prisma.TransactionClient) =>
  recordAudit(user, { action, entityType: 'DatabaseCheck', entityId: check.id, projectId, details }, tx);

export const findOwnCheck = (checkId: string, organizationId: string) =>
  prisma.databaseCheck.findFirst({
    where: { id: checkId, environment: { project: { organizationId } } },
    include: { environment: { select: { id: true, projectId: true, dbConnectionString: true } } },
  });
export type OwnCheck = NonNullable<Awaited<ReturnType<typeof findOwnCheck>>>;

export async function listChecks(environmentId: string) {
  const checks = await prisma.databaseCheck.findMany({ where: { environmentId }, orderBy: { name: 'asc' }, include: lastRunInclude });
  return checks.map(toView);
}

/** Null when the environment already holds the maximum number of checks. */
export async function createCheck(user: AuthUser, environment: CheckEnvironment, input: CheckInput) {
  return prisma.$transaction(async (tx) => {
    if ((await tx.databaseCheck.count({ where: { environmentId: environment.id } })) >= MAX_CHECKS_PER_ENVIRONMENT) return null;
    const check = await tx.databaseCheck.create({ data: { ...input, environmentId: environment.id }, include: lastRunInclude });
    const { name, query, expectation, expected } = check;
    await auditCheck(user, 'database_check.created', check, environment.projectId, { name, query, expectation, expected }, tx);
    return toView(check);
  });
}

export async function updateCheck(user: AuthUser, { environment, ...before }: OwnCheck, input: CheckInput) {
  return prisma.$transaction(async (tx) => {
    const after = await tx.databaseCheck.update({ where: { id: before.id }, data: input, include: lastRunInclude });
    const changes = diffFields(before, after, CHECK_FIELDS);
    if (Object.keys(changes).length > 0) {
      await auditCheck(user, 'database_check.updated', after, environment.projectId, { name: after.name, changes }, tx);
    }
    return toView(after);
  });
}

export async function deleteCheck(user: AuthUser, { environment, ...check }: OwnCheck): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.databaseCheck.delete({ where: { id: check.id } });
    await auditCheck(user, 'database_check.deleted', check, environment.projectId, { name: check.name, query: check.query }, tx);
  });
}

export async function listRuns(checkId: string, page: { limit: number; offset: number }) {
  const where = { checkId };
  const [runs, total] = await prisma.$transaction([
    prisma.databaseCheckRun.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit,
      skip: page.offset,
      include: runInclude,
    }),
    prisma.databaseCheckRun.count({ where }),
  ]);
  return { runs, total };
}

const saveRun = (user: AuthUser, checkId: string, { status, message, durationMs }: CheckOutcome) =>
  prisma.databaseCheckRun.create({ data: { checkId, status, message, durationMs, executedById: user.id }, include: runInclude });

/** Connection problems found before the first query also become ERROR outcomes. */
async function connectOr<T>(storedConnection: string, use: (target: TargetDatabase) => Promise<T>, onProblem: (outcome: CheckOutcome) => Promise<T>) {
  try {
    return await withTargetDatabase(storedConnection, use);
  } catch (error) {
    if (!(error instanceof TargetError)) throw error;
    return onProblem({ status: 'ERROR', message: error.message, durationMs: 0, isConnectionProblem: true });
  }
}

export const runOne = (user: AuthUser, check: DatabaseCheck, storedConnection: string) =>
  connectOr(
    storedConnection,
    async (target) => saveRun(user, check.id, await runCheck(target, check)),
    (outcome) => saveRun(user, check.id, outcome),
  );

type SavedRun = Awaited<ReturnType<typeof saveRun>>;

export interface RunAllResult {
  passed: number;
  failed: number;
  errors: number;
  skipped: number;
  results: Array<{ checkId: string; name: string; run: SavedRun | null }>;
}

/** One after the other on one connection, so that a run cannot overload the target database. */
export async function runAll(user: AuthUser, environmentId: string, storedConnection: string): Promise<RunAllResult> {
  const checks = await prisma.databaseCheck.findMany({ where: { environmentId }, orderBy: { name: 'asc' } });
  const deadline = Date.now() + RUN_ALL_BUDGET_MS;

  const runEach = async (target: TargetDatabase | null, known: CheckOutcome | null) => {
    let connectionProblem = known;
    const results: RunAllResult['results'] = [];
    for (const check of checks) {
      let run: SavedRun | null = null;
      if (Date.now() < deadline) {
        const outcome = connectionProblem ?? (await runCheck(target!, check));
        // A dead connection fails every remaining check the same way: do not wait for each timeout.
        if (outcome.isConnectionProblem) connectionProblem = { ...outcome, durationMs: 0 };
        run = await saveRun(user, check.id, outcome);
      }
      results.push({ checkId: check.id, name: check.name, run });
    }
    return results;
  };

  const results = await connectOr(
    storedConnection,
    (target) => runEach(target, null),
    (outcome) => runEach(null, outcome),
  );
  const count = (status: string) => results.filter(({ run }) => run?.status === status).length;
  return {
    passed: count('PASSED'),
    failed: count('FAILED'),
    errors: count('ERROR'),
    skipped: results.filter(({ run }) => !run).length,
    results,
  };
}
