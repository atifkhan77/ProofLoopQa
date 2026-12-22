import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { prisma, type Role } from '@proofloop/prisma';

/**
 * Module 15 Database Sentinel: encrypted connections, query guard and limits, saved checks,
 * check builder, schema browser, RBAC, tenancy, audit trail and the organization rate limit.
 *
 * The slot's own test database is the target (127.0.0.1:5433 is on SSRF_ALLOWED_TARGETS).
 */

const API = `${API_ORIGIN}/api/`;
const runId = Date.now();
const ORG_PREFIX = `E2E DbSentinel ${runId}`;
const TARGET = process.env.DATABASE_URL!.replace('@localhost:', '@127.0.0.1:');
const targetUrl = new URL(TARGET);

test.describe.configure({ mode: 'serial' });

let anon: APIRequestContext;
let admin: APIRequestContext;
let engineer: APIRequestContext;
let viewer: APIRequestContext;
let other: APIRequestContext;
let orgId: string;
let environmentId: string;
let checkId: string;

// Tables with one orphan, one duplicate and one NULL each, created in the target database.
const PARENT = `sentinel_parent_${runId}`;
const CHILD = `sentinel_child_${runId}`;

async function register(tag: string) {
  const res = await anon.post('auth/register', {
    data: { email: `e2e-dbs-${tag}-${runId}@example.com`, password: 'Passw0rd!', firstName: 'Db', lastName: tag, organizationName: `${ORG_PREFIX} ${tag}` },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { token: string; user: { id: string; organizationId: string } };
}
const client = (token: string) => request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });

async function member(role: Role) {
  const u = await register(role.toLowerCase());
  await prisma.user.update({ where: { id: u.user.id }, data: { role, organizationId: orgId } });
  return client(u.token);
}

async function newEnvironment(ctx: APIRequestContext, name: string) {
  const projectId = (await (await ctx.post('projects', { data: { name } })).json()).id;
  return (await (await ctx.post(`projects/${projectId}/environments`, { data: { name: 'QA' } })).json()).id as string;
}

const db = (path: string, env = environmentId) => `environments/${env}/database/${path}`;
const runQuery = (query: string) => admin.post(db('query'), { data: { query } });

test.beforeAll(async () => {
  anon = await request.newContext({ baseURL: API });
  const a = await register('admin');
  orgId = a.user.organizationId;
  admin = await client(a.token);
  engineer = await member('QA_ENGINEER');
  viewer = await member('VIEWER');
  other = await client((await register('other')).token);
  environmentId = await newEnvironment(admin, 'Sentinel');
  await prisma.$executeRawUnsafe(`CREATE TABLE "${PARENT}" (id int PRIMARY KEY, code text)`);
  await prisma.$executeRawUnsafe(`CREATE TABLE "${CHILD}" (id int PRIMARY KEY, parent_id int, "update" text)`);
  await prisma.$executeRawUnsafe(`INSERT INTO "${PARENT}" VALUES (1, 'A'), (2, 'A'), (3, NULL), (4, NULL)`);
  await prisma.$executeRawUnsafe(`INSERT INTO "${CHILD}" VALUES (1, 1, 'x'), (2, 99, 'y'), (3, NULL, 'z')`);
});

test.afterAll(async () => {
  await Promise.all([anon, admin, engineer, viewer, other].map((c) => c?.dispose()));
  await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "${CHILD}", "${PARENT}"`);
  await prisma.organization.deleteMany({ where: { name: { startsWith: ORG_PREFIX } } });
  await prisma.$disconnect();
});

// ---------- Connection ----------

test('saveConnection_validUrl_isEncryptedAtRest', async () => {
  // Act
  const res = await admin.put(db('connection'), { data: { connectionString: TARGET } });

  // Assert
  expect(res.status()).toBe(200);
  const { dbConnectionString } = await prisma.projectEnvironment.findUniqueOrThrow({ where: { id: environmentId } });
  expect(dbConnectionString).toMatch(/^enc:v1:/);
  expect(dbConnectionString).not.toContain(targetUrl.password);
});

test('saveConnection_hostOverrideParameter_isRejected', async () => {
  // Arrange: the driver prefers ?host= over the checked host, which would bypass the SSRF guard
  const target = new URL(TARGET);
  target.searchParams.set('host', '10.0.0.5');

  // Act
  const res = await admin.put(db('connection'), { data: { connectionString: target.toString() } });

  // Assert
  expect(res.status()).toBe(400);
});

test('saveConnection_unparsableUrl_returns400', async () => {
  const res = await admin.put(db('connection'), { data: { connectionString: 'postgresql://u:p@host:notaport/db' } });
  expect(res.status()).toBe(400);
});

test('runQuery_wrongCredentials_errorRevealsNoConnectionDetails', async () => {
  // Arrange
  const env = await newEnvironment(admin, 'Sentinel bad login');
  const bad = new URL(TARGET);
  bad.username = 'secret_user';
  bad.password = 'secret_password';
  expect((await admin.put(db('connection', env), { data: { connectionString: bad.toString() } })).status()).toBe(200);

  // Act
  const res = await admin.post(db('query', env), { data: { query: 'SELECT 1' } });

  // Assert
  expect(res.status()).toBe(400);
  expect(await res.text()).not.toMatch(/secret_user|secret_password|127\.0\.0\.1|5433/);
});

test('runQuery_harmlessUseOfForbiddenWords_isAccepted', async () => {
  const res = await runQuery(`SELECT 'delete; drop' AS "update"`);
  expect(res.status()).toBe(200);
  expect((await res.json()).rows).toEqual([{ update: 'delete; drop' }]);
});

test('runQuery_legacyPlaintextConnection_stillWorks', async () => {
  // Arrange: a row written before connections were encrypted
  const env = await newEnvironment(admin, 'Sentinel legacy');
  await prisma.projectEnvironment.update({ where: { id: env }, data: { dbConnectionString: TARGET } });

  // Act
  const res = await admin.post(db('query', env), { data: { query: 'SELECT 1 AS n' } });

  // Assert
  expect(res.status()).toBe(200);
  expect((await res.json()).rows).toEqual([{ n: 1 }]);
});

test('testConnection_reachableAndUnreachable_reportsBoth', async () => {
  // Arrange
  const wrongDatabase = new URL(TARGET);
  wrongDatabase.pathname = '/no_such_database';

  // Act
  const saved = await admin.post(db('connection/test'));
  const candidate = await admin.post(db('connection/test'), { data: { connectionString: wrongDatabase.toString() } });

  // Assert
  expect(await saved.json()).toMatchObject({ ok: true, serverVersion: expect.stringMatching(/^\d+/) });
  const body = await candidate.json();
  expect(body).toMatchObject({ ok: false, error: 'The database named in the connection does not exist on the server' });
  expect((await engineer.post(db('connection/test'))).status()).toBe(403);
});

// ---------- Query limits and serialisation ----------

test('runQuery_specialTypes_areSerialisedWithoutLoss', async () => {
  const res = await runQuery(
    `SELECT 9007199254740993::bigint AS big, 1.50::numeric AS price, '\\xdead'::bytea AS bytes, '2026-01-02T03:04:05Z'::timestamptz = now() AS same, interval '1 day' AS span, NULL AS nothing`,
  );
  expect(res.status()).toBe(200);
  expect((await res.json()).rows).toEqual([{ big: '9007199254740993', price: '1.50', bytes: '\\xdead', same: false, span: '1 day', nothing: null }]);
});

test('runQuery_moreRowsThanTheLimit_isTruncatedAt100InOrder', async () => {
  const body = await (await runQuery('SELECT g FROM generate_series(1, 1000000) AS g ORDER BY g DESC -- newest first')).json();
  expect(body).toMatchObject({ rowCount: 100, truncated: true, fields: ['g'] });
  expect(body.rows[0]).toEqual({ g: 1000000 });
});

test('runQuery_hugeValues_areCutBySize', async () => {
  const res = await runQuery("SELECT repeat('x', 400000) AS big FROM generate_series(1, 50)");
  expect(await res.json()).toMatchObject({ rowCount: 2, truncated: true });
});

test('runQuery_explain_returnsThePlan', async () => {
  const body = await (await runQuery('EXPLAIN SELECT 1')).json();
  expect(body.fields).toEqual(['QUERY PLAN']);
});

test('runQuery_attemptsToWrite_changeNothing', async () => {
  for (const query of [
    `SELECT 1; COMMIT; DELETE FROM "${CHILD}"`,
    `WITH d AS (DELETE FROM "${CHILD}" RETURNING *) SELECT * FROM d`,
    `EXPLAIN ANALYZE DELETE FROM "${CHILD}"`,
    "SELECT set_config('transaction_read_only', 'off', true)",
    'SELECT pg_sleep(60)',
  ]) {
    const res = await runQuery(query);
    expect(res.status(), query).toBe(400);
    expect((await res.json()).error, query).toMatch(/^Security Violation: /);
  }
  const [{ n }] = await prisma.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "${CHILD}"`);
  expect(n).toBe(3);
});

// ---------- Schema browser and check builder ----------

test('getSchema_configuredTarget_listsTablesAndColumns', async () => {
  // Act
  const res = await engineer.get(db('schema'));

  // Assert
  expect(res.status()).toBe(200);
  const { tables } = await res.json();
  expect(tables).toContainEqual({
    schema: 'public',
    table: CHILD,
    type: 'TABLE',
    columns: [
      { name: 'id', dataType: 'integer', nullable: false },
      { name: 'parent_id', dataType: 'integer', nullable: true },
      { name: 'update', dataType: 'text', nullable: true },
    ],
  });
  expect((await viewer.get(db('schema'))).status()).toBe(403);
});

test('buildCheck_unknownOrHostileIdentifier_returns400', async () => {
  const source = { schema: 'public', table: CHILD, column: 'id"; DROP TABLE x; --' };
  const res = await engineer.post(db('checks/build'), { data: { kind: 'MISSING_VALUES', source } });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toContain('does not exist in the target database');
});

test('buildCheck_allTemplates_findTheBadRows', async () => {
  // Arrange: expected number of offending rows per template
  const child = { schema: 'public', table: CHILD };
  const parent = { schema: 'public', table: PARENT };
  const cases = [
    { template: { kind: 'ORPHANED_ROWS', source: { ...child, column: 'parent_id' }, parent: { ...parent, column: 'id' } }, found: '1 row' },
    { template: { kind: 'DUPLICATES', source: { ...parent, columns: ['code'] } }, found: '1 row' },
    { template: { kind: 'MISSING_VALUES', source: { ...parent, column: 'code' } }, found: '2 rows' },
  ];

  for (const { template, found } of cases) {
    // Act: build, save as an engineer, run
    const built = await engineer.post(db('checks/build'), { data: template });
    expect(built.status(), template.kind).toBe(200);
    const saved = await engineer.post(db('checks'), { data: await built.json() });
    expect(saved.status(), template.kind).toBe(201);
    checkId = (await saved.json()).id;
    const run = await engineer.post(`database/checks/${checkId}/run`);

    // Assert
    expect(run.status()).toBe(201);
    expect(await run.json()).toMatchObject({ status: 'FAILED', message: `Expected no rows, found ${found}`, executedBy: { lastName: 'qa_engineer' } });
  }
});

// ---------- Saved checks ----------

test('createCheck_invalidInput_returns400WithFieldDetails', async () => {
  for (const [data, field] of [
    [{ name: 'Bad', query: 'DELETE FROM t', expectation: 'NO_ROWS' }, 'query'],
    [{ name: 'Bad', query: 'SELECT 1', expectation: 'ROW_COUNT_EQUALS', expected: 'many' }, 'expected'],
    [{ name: '', query: 'SELECT 1', expectation: 'NO_ROWS' }, 'name'],
  ] as const) {
    const res = await admin.post(db('checks'), { data });
    expect(res.status()).toBe(400);
    expect((await res.json()).details).toHaveProperty(field);
  }
});

test('updateCheck_newExpectation_passesAndKeepsHistory', async () => {
  // Act: 2 parents have no code, so expecting exactly 2 rows passes
  const updated = await engineer.patch(`database/checks/${checkId}`, { data: { expectation: 'ROW_COUNT_EQUALS', expected: '2' } });
  const run = await engineer.post(`database/checks/${checkId}/run`);

  // Assert
  expect(updated.status()).toBe(200);
  expect((await run.json()).status).toBe('PASSED');
  const history = await viewer.get(`database/checks/${checkId}/runs?limit=1`);
  expect(history.headers()['x-total-count']).toBe('2');
  expect((await history.json()).map((r: { status: string }) => r.status)).toEqual(['PASSED']);
});

test('updateCheck_incompleteOrDuplicate_isRejected', async () => {
  const path = `database/checks/${checkId}`;
  expect((await admin.patch(path, { data: { expected: null } })).status()).toBe(400);
  const [taken] = (await (await admin.get(db('checks'))).json()).filter((c: { id: string }) => c.id !== checkId);
  expect((await admin.patch(path, { data: { name: taken.name } })).status()).toBe(409);
});

test('runAll_mixedChecks_separatesFailedFromError', async () => {
  // Arrange: two checks above fail, one passes; add one scalar that passes and one broken query
  for (const data of [
    { name: 'Scalar', query: 'SELECT 7.0 AS n', expectation: 'SCALAR_EQUALS', expected: '7' },
    { name: 'Broken', query: 'SELECT * FROM table_that_does_not_exist', expectation: 'NO_ROWS' },
  ]) {
    expect((await admin.post(db('checks'), { data })).status()).toBe(201);
  }

  // Act
  const res = await engineer.post(db('checks/run'));

  // Assert
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body).toMatchObject({ passed: 2, failed: 2, errors: 1, skipped: 0 });
  const broken = body.results.find((r: { name: string }) => r.name === 'Broken');
  expect(broken.run.message).toContain('does not exist');
  const list = await (await viewer.get(db('checks'))).json();
  expect(list.find((c: { name: string }) => c.name === 'Broken').lastRun.status).toBe('ERROR');
});

test('viewer_anyWriteOrRun_returns403', async () => {
  const check = { name: 'V', query: 'SELECT 1', expectation: 'HAS_ROWS' };
  const responses = await Promise.all([
    viewer.post(db('query'), { data: { query: 'SELECT 1' } }),
    viewer.put(db('connection'), { data: { connectionString: null } }),
    viewer.post(db('checks'), { data: check }),
    viewer.post(db('checks/build'), { data: {} }),
    viewer.post(db('checks/run')),
    viewer.post(`database/checks/${checkId}/run`),
    viewer.patch(`database/checks/${checkId}`, { data: { name: 'V' } }),
    viewer.delete(`database/checks/${checkId}`),
  ]);
  expect(responses.map((r) => r.status())).toEqual(Array(8).fill(403));
});

test('otherOrganization_everyRoute_returns404', async () => {
  const check = { name: 'O', query: 'SELECT 1', expectation: 'HAS_ROWS' };
  const responses = await Promise.all([
    other.get(db('connection')),
    other.put(db('connection'), { data: { connectionString: null } }),
    other.post(db('connection/test')),
    other.post(db('query'), { data: { query: 'SELECT 1' } }),
    other.get(db('schema')),
    other.get(db('checks')),
    other.post(db('checks'), { data: check }),
    other.post(db('checks/run')),
    other.post(`database/checks/${checkId}/run`),
    other.get(`database/checks/${checkId}/runs`),
    other.patch(`database/checks/${checkId}`, { data: { name: 'O' } }),
    other.delete(`database/checks/${checkId}`),
  ]);
  expect(responses.map((r) => r.status())).toEqual(Array(12).fill(404));
});

test('removeConnection_thenRun_isRefusedAndChecksRemain', async () => {
  // Act
  const removed = await admin.put(db('connection'), { data: { connectionString: null } });

  // Assert
  expect(await removed.json()).toMatchObject({ hasConnectionString: false, dbConnectionString: null });
  const run = await admin.post(`database/checks/${checkId}/run`);
  expect(run.status()).toBe(400);
  expect((await run.json()).error).toBe('No target database configured for this environment');
  expect(await (await admin.get(db('checks'))).json()).toHaveLength(5);
});

test('deleteCheck_engineer_removesCheckAndHistory', async () => {
  expect((await engineer.delete(`database/checks/${checkId}`)).status()).toBe(204);
  expect(await prisma.databaseCheckRun.count({ where: { checkId } })).toBe(0);
});

test('auditTrail_allChanges_areRecordedWithoutSecretsOrResults', async () => {
  // Act
  const logs = await prisma.auditLog.findMany({ where: { organizationId: orgId, action: { startsWith: 'database_' } } });

  // Assert
  expect(new Set(logs.map((log) => log.action))).toEqual(
    new Set([
      'database_connection.updated',
      'database_connection.removed',
      'database_query.executed',
      'database_check.created',
      'database_check.updated',
      'database_check.deleted',
    ]),
  );
  const text = JSON.stringify(logs);
  expect(text).toContain('SELECT 9007199254740993::bigint'); // the query itself
  expect(text).not.toContain(targetUrl.password);
  expect(text).not.toContain('"rows"');
});

test('rateLimit_perOrganization_returns429WithoutAffectingOthers', async () => {
  // Arrange: a fresh organization and an environment without a target (each request still counts)
  const fresh = await client((await register('limited')).token);
  const env = await newEnvironment(fresh, 'Limited');

  // Act
  const responses = await Promise.all(Array.from({ length: 31 }, () => fresh.post(db('query', env), { data: { query: 'SELECT 1' } })));

  // Assert
  expect(responses.filter((r) => r.status() === 429)).toHaveLength(1);
  expect((await other.post(db('query'), { data: { query: 'SELECT 1' } })).status()).toBe(404);
  await fresh.dispose();
});
