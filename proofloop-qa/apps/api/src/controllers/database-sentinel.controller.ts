import type { Response } from 'express';
import { prisma } from '../db';
import type { AuthRequest } from '../middlewares/auth.middleware';
import { recordAudit } from '../services/audit.service';
import {
  createCheck,
  deleteCheck,
  findOwnCheck,
  listChecks,
  listRuns,
  MAX_CHECKS_PER_ENVIRONMENT,
  runAll,
  runOne,
  updateCheck,
} from '../services/database-sentinel/check.service';
import { assertSafeConnection, encryptConnection } from '../services/database-sentinel/connection';
import { TargetError } from '../services/database-sentinel/errors';
import { withTargetDatabase } from '../services/database-sentinel/executor';
import { guardQuery } from '../services/database-sentinel/query-guard';
import type { QueryResult } from '../services/database-sentinel/result';
import { buildVerifiedCheck, readSchema } from '../services/database-sentinel/schema-browser';
import { handleError, isUniqueViolation } from '../utils/http-error';
import { pagingSchema } from '../validations/common.validation';
import {
  checkPatchSchema,
  checkSchema,
  checkTemplateSchema,
  connectionSchema,
  querySchema,
  testConnectionSchema,
} from '../validations/database-sentinel.validation';

const notFound = (res: Response, entity: string) => {
  res.status(404).json({ error: `${entity} not found` });
};

function fail(error: unknown, res: Response): void {
  if (error instanceof TargetError) {
    res.status(400).json({ error: error.message });
    return;
  }
  if (isUniqueViolation(error)) {
    res.status(409).json({ error: 'A check with this name already exists in this environment' });
    return;
  }
  handleError(error, res);
}

const findOwnEnvironment = (environmentId: string, organizationId: string) =>
  prisma.projectEnvironment.findFirst({ where: { id: environmentId, project: { organizationId } } });
type Environment = NonNullable<Awaited<ReturnType<typeof findOwnEnvironment>>>;

/**
 * Never fall back to the application database when there is no connection: it holds every
 * tenant's data (users, password hashes, reset tokens, integration secrets).
 */
function requireConnection(environment: { dbConnectionString: string | null }): string {
  if (!environment.dbConnectionString) throw new TargetError('No target database configured for this environment');
  return environment.dbConnectionString;
}

type EnvironmentHandler = (environment: Environment, req: AuthRequest, res: Response) => Promise<void>;
type CheckHandler = (check: NonNullable<Awaited<ReturnType<typeof findOwnCheck>>>, req: AuthRequest, res: Response) => Promise<void>;

/** Loads the environment of the caller's organization (404 otherwise) and maps errors. */
const forEnvironment = (handler: EnvironmentHandler) => async (req: AuthRequest, res: Response) => {
  try {
    const environment = await findOwnEnvironment(req.params.environmentId, req.user!.organizationId);
    if (!environment) return notFound(res, 'Environment');
    await handler(environment, req, res);
  } catch (error) {
    fail(error, res);
  }
};

const forCheck = (handler: CheckHandler) => async (req: AuthRequest, res: Response) => {
  try {
    const check = await findOwnCheck(req.params.checkId, req.user!.organizationId);
    if (!check) return notFound(res, 'Check');
    await handler(check, req, res);
  } catch (error) {
    fail(error, res);
  }
};

// ---------- Connection ----------

const connectionView = ({ id, name, dbConnectionString }: Environment) => ({
  environmentId: id,
  name,
  hasConnectionString: !!dbConnectionString,
  dbConnectionString: dbConnectionString ? '********' : null,
});

export const getDatabaseConnection = forEnvironment(async (environment, _req, res) => {
  res.json(connectionView(environment));
});

export const updateDatabaseConnection = forEnvironment(async (environment, req, res) => {
  const connectionString = connectionSchema.parse(req.body).connectionString || null;
  if (connectionString) await assertSafeConnection(connectionString);

  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.projectEnvironment.update({
      where: { id: environment.id },
      data: { dbConnectionString: connectionString ? encryptConnection(connectionString) : null },
    });
    if (connectionString || environment.dbConnectionString) {
      const action = connectionString ? 'database_connection.updated' : 'database_connection.removed';
      const details = { environment: environment.name };
      await recordAudit(req.user!, { action, entityType: 'ProjectEnvironment', entityId: saved.id, projectId: saved.projectId, details }, tx);
    }
    return saved;
  });
  res.json({ ...connectionView(updated), message: 'Database connection configuration updated successfully' });
});

/** Answers 200 with ok: false when the database cannot be reached: the test itself worked. */
export const testDatabaseConnection = forEnvironment(async (environment, req, res) => {
  const candidate = testConnectionSchema.parse(req.body ?? {}).connectionString;
  const connection = candidate ? encryptConnection(candidate) : requireConnection(environment);
  const start = Date.now();
  try {
    const { rows } = await withTargetDatabase(connection, (target) => target.select(`SELECT current_setting('server_version') AS version`));
    res.json({ ok: true, serverVersion: rows[0].version, durationMs: Date.now() - start });
  } catch (error) {
    if (!(error instanceof TargetError)) throw error;
    res.json({ ok: false, error: error.message, durationMs: Date.now() - start });
  }
});

// ---------- Ad hoc queries ----------

type RunOutcome = { status: 'SUCCEEDED'; rowCount: number; truncated: boolean } | { status: 'FAILED'; error: string };

/** The query text is kept, never its results. */
const auditQuery = (req: AuthRequest, environment: Environment, query: string, outcome: RunOutcome & { durationMs: number }) =>
  recordAudit(req.user!, {
    action: 'database_query.executed',
    entityType: 'ProjectEnvironment',
    entityId: environment.id,
    projectId: environment.projectId,
    details: { environment: environment.name, query, ...outcome },
  });

async function runAudited(req: AuthRequest, environment: Environment, query: string, guard: { sql: string; isExplain: boolean }) {
  const connection = requireConnection(environment);
  const start = Date.now();
  let result: QueryResult;
  try {
    result = await withTargetDatabase(connection, (target) => (guard.isExplain ? target.explain(guard.sql) : target.select(guard.sql)));
  } catch (error) {
    if (error instanceof TargetError) {
      await auditQuery(req, environment, query, { status: 'FAILED', error: error.message, durationMs: Date.now() - start });
    }
    throw error;
  }
  const durationMs = Date.now() - start;
  await auditQuery(req, environment, query, { status: 'SUCCEEDED', rowCount: result.rows.length, truncated: result.truncated, durationMs });
  return { ...result, durationMs };
}

export const executeDatabaseSentinelQuery = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const environmentId = req.params.environmentId || req.body?.environmentId;
    if (!environmentId || typeof environmentId !== 'string') {
      res.status(400).json({ error: 'environmentId is required' });
      return;
    }
    const parsed = querySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0].code === 'too_big' ? 'SQL query is too long' : 'SQL query string is required' });
      return;
    }
    const { query } = parsed.data;
    const guard = guardQuery(query);
    if (!guard.ok) {
      res.status(400).json({ error: `Security Violation: ${guard.reason}` });
      return;
    }
    const environment = await findOwnEnvironment(environmentId, req.user!.organizationId);
    if (!environment) return notFound(res, 'Environment');

    const { rows, fields, truncated, durationMs } = await runAudited(req, environment, query, guard);
    res.json({
      environmentName: environment.name,
      query,
      rowCount: rows.length,
      fields,
      rows,
      truncated,
      durationMs,
      executedAt: new Date().toISOString(),
    });
  } catch (error) {
    fail(error, res);
  }
};

// ---------- Schema and check builder ----------

export const getDatabaseSchema = forEnvironment(async (environment, _req, res) => {
  res.json(await withTargetDatabase(requireConnection(environment), readSchema));
});

export const buildDatabaseCheck = forEnvironment(async (environment, req, res) => {
  const template = checkTemplateSchema.parse(req.body);
  const result = await withTargetDatabase(requireConnection(environment), (target) => buildVerifiedCheck(target, template));
  if ('missing' in result) {
    res.status(400).json({ error: `Column ${result.missing} does not exist in the target database` });
    return;
  }
  res.json(result.check);
});

// ---------- Saved checks ----------

export const getDatabaseChecks = forEnvironment(async (environment, _req, res) => {
  res.json(await listChecks(environment.id));
});

export const createDatabaseCheck = forEnvironment(async (environment, req, res) => {
  const check = await createCheck(req.user!, environment, checkSchema.parse(req.body));
  if (!check) {
    res.status(409).json({ error: `An environment can have at most ${MAX_CHECKS_PER_ENVIRONMENT} checks` });
    return;
  }
  res.status(201).json(check);
});

export const runAllDatabaseChecks = forEnvironment(async (environment, req, res) => {
  res.json(await runAll(req.user!, environment.id, requireConnection(environment)));
});

export const updateDatabaseCheck = forCheck(async (check, req, res) => {
  const { name, description, query, expectation, expected } = check;
  const merged = { name, description, query, expectation, expected, ...checkPatchSchema.parse(req.body) };
  res.json(await updateCheck(req.user!, check, checkSchema.parse(merged)));
});

export const deleteDatabaseCheck = forCheck(async (check, req, res) => {
  await deleteCheck(req.user!, check);
  res.status(204).end();
});

export const runDatabaseCheck = forCheck(async (check, req, res) => {
  res.status(201).json(await runOne(req.user!, check, requireConnection(check.environment)));
});

export const getDatabaseCheckRuns = forCheck(async (check, req, res) => {
  const { runs, total } = await listRuns(check.id, pagingSchema.parse(req.query));
  res.setHeader('X-Total-Count', String(total));
  res.json(runs);
});
