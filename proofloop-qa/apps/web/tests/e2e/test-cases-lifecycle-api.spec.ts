import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { prisma, type Role } from '@proofloop/prisma';

/**
 * Module 4 API: edit with optimistic concurrency, delete, duplicate, filters/sort/paging, bulk
 * actions, history, design hints and CSV import/export.
 */

const API = `${API_ORIGIN}/api/`;
const runId = Date.now();
const ORG_PREFIX = `E2E TcLife ${runId}`;
const UNKNOWN_ID = '00000000-0000-0000-0000-000000000000';

test.describe.configure({ mode: 'serial' });

let anon: APIRequestContext;
let admin: APIRequestContext;
let engineer: APIRequestContext;
let viewer: APIRequestContext;
let other: APIRequestContext;
let adminId: string;
let orgAId: string;
let projectId: string;
let requirementId: string;

type Row = { id: string; tcId: string; title: string; tags: string[]; updatedAt: string; usage: Record<string, number> };

async function register(tag: string) {
  const res = await anon.post('auth/register', {
    data: { email: `e2e-tclife-${tag}-${runId}@example.com`, password: 'Passw0rd!', firstName: 'E2E', lastName: tag, organizationName: `${ORG_PREFIX} ${tag}` },
  });
  expect(res.status()).toBe(201);
  const { user, token } = await res.json();
  return { id: user.id as string, organizationId: user.organizationId as string, token: token as string };
}

const client = (token: string) => request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });

async function memberOfOrgA(role: Role) {
  const user = await register(role.toLowerCase());
  await prisma.user.update({ where: { id: user.id }, data: { role, organizationId: orgAId } });
  return client(user.token);
}

const newProject = async (name: string) => (await (await admin.post('projects', { data: { name } })).json()).id as string;

async function create(project: string, tcId: string, extra: object = {}): Promise<Row> {
  const res = await admin.post(`projects/${project}/test-cases`, {
    data: { tcId, title: `${tcId} title`, priority: 'HIGH', testType: 'UI', automationStatus: 'MANUAL', ...extra },
  });
  expect(res.status()).toBe(201);
  return res.json();
}

const list = async (project: string, query = '') => {
  const res = await viewer.get(`projects/${project}/test-cases${query}`);
  expect(res.status()).toBe(200);
  return { ids: ((await res.json()) as Row[]).map((row) => row.tcId), total: res.headers()['x-total-count'] };
};

const importCsv = (api: APIRequestContext, project: string, csv: string, dryRun?: boolean) =>
  api.post(`projects/${project}/test-cases/import${dryRun === undefined ? '' : `?dryRun=${dryRun}`}`, {
    data: csv,
    headers: { 'Content-Type': 'text/csv' },
  });

test.beforeAll(async () => {
  anon = await request.newContext({ baseURL: API });
  const a = await register('admin');
  adminId = a.id;
  orgAId = a.organizationId;
  admin = await client(a.token);
  engineer = await memberOfOrgA('QA_ENGINEER');
  viewer = await memberOfOrgA('VIEWER');
  other = await client((await register('other')).token);

  projectId = await newProject('Lifecycle');
  const mod = await (await admin.post(`projects/${projectId}/modules`, { data: { name: 'Auth' } })).json();
  requirementId = (
    await (
      await admin.post(`modules/${mod.id}/requirements`, {
        data: { reqId: 'REQ-001', title: 'Login', description: 'd', priority: 'HIGH', businessCriticality: 'HIGH' },
      })
    ).json()
  ).id;
});

test.afterAll(async () => {
  await Promise.all([anon, admin, engineer, viewer, other].map((c) => c?.dispose()));
  await prisma.defect.deleteMany({ where: { project: { organization: { name: { startsWith: ORG_PREFIX } } } } });
  await prisma.organization.deleteMany({ where: { name: { startsWith: ORG_PREFIX } } });
  await prisma.$disconnect();
});

// ---------- Edit ----------

test('patch_fieldsAndSteps_replacesStepsKeepsOmittedFieldsAndAudits', async () => {
  const before = await create(projectId, 'TC-001', {
    description: 'keep me', preconditions: 'clear me', requirementId,
    steps: [{ action: 'one', expectedResult: 'r1' }, { action: 'two', expectedResult: 'r2' }],
  });

  const res = await engineer.patch(`test-cases/${before.id}`, {
    data: {
      updatedAt: before.updatedAt, title: ' New title ', preconditions: '', requirementId: '', tags: ['Smoke', 'smoke'],
      steps: [{ action: 'two', expectedResult: 'r2' }, { action: 'three', expectedResult: 'r3' }, { action: 'one', expectedResult: 'r1' }],
    },
  });

  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body).toMatchObject({ tcId: 'TC-001', title: 'New title', description: 'keep me', preconditions: null, requirementId: null, requirement: null, tags: ['smoke'] });
  expect(body.steps.map((s: { stepNumber: number; action: string }) => [s.stepNumber, s.action])).toEqual([[1, 'two'], [2, 'three'], [3, 'one']]);
  expect(body.updatedAt > before.updatedAt).toBe(true);
  const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityId: before.id, action: 'test_case.updated' } });
  expect(audit.details).toMatchObject({ tcId: 'TC-001', changes: { title: { from: 'TC-001 title', to: 'New title' } } });
});

test('patch_staleVersion_returns409AndChangesNothing', async () => {
  const before = await create(projectId, 'TC-STALE', { steps: [{ action: 'a', expectedResult: 'b' }] });
  expect((await admin.patch(`test-cases/${before.id}`, { data: { updatedAt: before.updatedAt, title: 'First' } })).status()).toBe(200);

  const res = await admin.patch(`test-cases/${before.id}`, { data: { updatedAt: before.updatedAt, title: 'Second', steps: [] } });

  expect(res.status()).toBe(409);
  const stored = await (await admin.get(`test-cases/${before.id}`)).json();
  expect(stored.title).toBe('First');
  expect(stored.steps).toHaveLength(1);
});

test('patch_concurrentSavesOfOneVersion_exactlyOneWins', async () => {
  const before = await create(projectId, 'TC-RACE');

  const responses = await Promise.all(
    [1, 2, 3, 4, 5].map((n) => admin.patch(`test-cases/${before.id}`, { data: { updatedAt: before.updatedAt, steps: [{ action: `save ${n}`, expectedResult: 'x' }] } })),
  );

  expect(responses.map((r) => r.status()).sort()).toEqual([200, 409, 409, 409, 409]);
  expect((await (await admin.get(`test-cases/${before.id}`)).json()).steps).toHaveLength(1);
});

test('patch_invalidInput_returns400WithFieldMessages', async () => {
  const { id, updatedAt } = await create(projectId, 'TC-INVALID');
  for (const [data, field] of [
    [{ title: 'x' }, 'updatedAt'],
    [{ updatedAt, title: ' ' }, 'title'],
    [{ updatedAt, testType: 'MANUAL' }, 'testType'],
    [{ updatedAt, steps: [{ action: 'a', expectedResult: '' }] }, 'steps'],
    [{ updatedAt, tags: ['a;b'] }, 'tags'],
    [{ updatedAt, requirementId: UNKNOWN_ID }, 'requirementId'],
  ] as const) {
    const res = await admin.patch(`test-cases/${id}`, { data });
    expect(res.status(), field).toBe(400);
    expect(Object.keys((await res.json()).details)).toEqual([field]);
  }
});

// ---------- Duplicate, history, delete ----------

test('duplicate_existingTestCase_getsNextIdAndCopiesDesign', async () => {
  const source = await create(projectId, 'TC-041', { automationStatus: 'AUTOMATED', tags: ['login'], requirementId, steps: [{ action: 'a', expectedResult: 'b' }] });

  const copies = await Promise.all([1, 2, 3].map(() => engineer.post(`test-cases/${source.id}/duplicate`)));

  expect(copies.map((r) => r.status())).toEqual([201, 201, 201]);
  const bodies = await Promise.all(copies.map((r) => r.json()));
  expect(bodies.map((b) => b.tcId).sort()).toEqual(['TC-042', 'TC-043', 'TC-044']);
  expect(bodies[0]).toMatchObject({ title: 'TC-041 title (copy)', automationStatus: 'MANUAL', tags: ['login'], requirementId, usage: { executions: 0, scripts: 0, defects: 0 } });
  expect(bodies[0].steps).toHaveLength(1);
});

test('history_executionsInTwoCycles_returnsLatestResultAndLinkedDefects', async () => {
  const testCase = await prisma.testCase.findFirstOrThrow({ where: { projectId, tcId: 'TC-041' } });
  const cycle = (cycleId: string, status: string, executedAt: Date | null) =>
    prisma.testCycle.create({
      data: { cycleId, name: cycleId, projectId, executions: { create: { testCaseId: testCase.id, status, executedAt, executedById: adminId } } },
      include: { executions: true },
    });
  await cycle('CYC-001', 'PASSED', new Date('2026-01-01'));
  const failed = await cycle('CYC-002', 'FAILED', new Date('2026-02-01'));
  await cycle('CYC-003', 'PENDING', null);
  const defect = { title: 'Broken', description: 'd', severity: 'HIGH', status: 'OPEN', projectId, reporterId: adminId };
  await prisma.defect.create({ data: { ...defect, bugId: 'BUG-1', testCaseId: testCase.id } });
  await prisma.defect.create({ data: { ...defect, bugId: 'BUG-2', testExecutionId: failed.executions[0].id } });

  const body = await (await viewer.get(`test-cases/${testCase.id}/history`)).json();

  expect(body.lastResult).toMatchObject({ status: 'FAILED' });
  expect(body.executions.map((e: { testCycle: { cycleId: string } }) => e.testCycle.cycleId)).toEqual(['CYC-002', 'CYC-001', 'CYC-003']);
  expect(body.totalExecutions).toBe(3);
  expect(body.defects.map((d: { bugId: string }) => d.bugId).sort()).toEqual(['BUG-1', 'BUG-2']);
});

test('delete_testCaseWithHistory_removesExecutionsAndScriptsKeepsDefects', async () => {
  const testCase = await prisma.testCase.findFirstOrThrow({ where: { projectId, tcId: 'TC-041' } });
  await prisma.automationProject.create({
    data: { name: 'Auto', projectId, scripts: { create: { fileName: 'a.spec.ts', code: '//', source: 'TEMPLATE', testCaseId: testCase.id } } },
  });
  expect((await (await viewer.get(`test-cases/${testCase.id}`)).json()).usage).toEqual({ executions: 3, scripts: 1, defects: 1 });

  const res = await engineer.delete(`test-cases/${testCase.id}`);

  expect(res.status()).toBe(204);
  expect((await admin.get(`test-cases/${testCase.id}`)).status()).toBe(404);
  expect(await prisma.testExecution.count({ where: { testCaseId: testCase.id } })).toBe(0);
  expect(await prisma.generatedScript.count({ where: { testCaseId: testCase.id } })).toBe(0);
  const defects = await prisma.defect.findMany({ where: { projectId } });
  expect(defects.map((d) => [d.testCaseId, d.testExecutionId])).toEqual([[null, null], [null, null]]);
  expect(await prisma.auditLog.count({ where: { entityId: testCase.id, action: 'test_case.deleted' } })).toBe(1);
});

// ---------- Filters, sort, paging ----------

test('list_filtersSortAndPaging_applyOnTheServer', async () => {
  const project = await newProject('Filters');
  const mod = await prisma.module.create({ data: { name: 'M', projectId: project } });
  const req = await prisma.requirement.create({
    data: { reqId: 'R-1', title: 'r', description: 'd', priority: 'LOW', businessCriticality: 'LOW', projectId: project, moduleId: mod.id },
  });
  await create(project, 'TC-10', { priority: 'LOW', tags: ['smoke', 'api'], testType: 'API' });
  await create(project, 'TC-2', { priority: 'HIGH', tags: ['smoke'], requirementId: req.id, title: 'Checkout' });
  await create(project, 'TC-1', { priority: 'MEDIUM', automationStatus: 'IN_PROGRESS', description: 'about CHECKOUT' });

  expect((await list(project)).ids).toEqual(['TC-1', 'TC-2', 'TC-10']);
  expect((await list(project)).total).toBeUndefined();
  expect((await list(project, '?q=checkout')).ids).toEqual(['TC-1', 'TC-2']);
  expect((await list(project, '?priority=HIGH')).ids).toEqual(['TC-2']);
  expect((await list(project, '?testType=API')).ids).toEqual(['TC-10']);
  expect((await list(project, '?automationStatus=IN_PROGRESS')).ids).toEqual(['TC-1']);
  expect((await list(project, `?requirementId=${req.id}`)).ids).toEqual(['TC-2']);
  expect((await list(project, '?requirementId=none')).ids).toEqual(['TC-1', 'TC-10']);
  expect((await list(project, '?tag=Smoke&priority=LOW')).ids).toEqual(['TC-10']);
  expect((await list(project, '?sort=tcId&order=asc')).ids).toEqual(['TC-1', 'TC-2', 'TC-10']);
  expect(await list(project, '?sort=tcId&order=desc&limit=2&offset=1')).toEqual({ ids: ['TC-2', 'TC-1'], total: '3' });
  expect((await list(project, '?sort=priority')).ids).toEqual(['TC-2', 'TC-1', 'TC-10']);
  expect(await list(project, '?limit=1&offset=2')).toEqual({ ids: ['TC-10'], total: '3' });
  expect(await (await viewer.get(`projects/${project}/test-cases/tags`)).json()).toEqual([{ tag: 'api', count: 1 }, { tag: 'smoke', count: 2 }]);
  for (const query of ['?priority=URGENT', '?limit=0', '?limit=201', '?sort=steps']) {
    expect((await viewer.get(`projects/${project}/test-cases${query}`)).status(), query).toBe(400);
  }
});

// ---------- Bulk ----------

test('bulk_eachAction_changesAllSelectedTestCases', async () => {
  const project = await newProject('Bulk');
  const rows = [await create(project, 'TC-1', { tags: ['old'] }), await create(project, 'TC-2'), await create(project, 'TC-3')];
  const ids = rows.slice(0, 2).map((row) => row.id);
  const bulk = async (data: object) => {
    const res = await engineer.post(`projects/${project}/test-cases/bulk`, { data: { ids, ...data } });
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ count: 2 });
  };

  await bulk({ action: 'setPriority', priority: 'LOW' });
  await bulk({ action: 'setAutomationStatus', automationStatus: 'IN_PROGRESS' });
  await bulk({ action: 'addTags', tags: ['New'] });
  await bulk({ action: 'removeTags', tags: ['old'] });

  const stored = await prisma.testCase.findMany({ where: { projectId: project }, orderBy: { tcId: 'asc' } });
  expect(stored.map((t) => [t.priority, t.automationStatus, t.tags])).toEqual([
    ['LOW', 'IN_PROGRESS', ['new']],
    ['LOW', 'IN_PROGRESS', ['new']],
    ['HIGH', 'MANUAL', []],
  ]);
  await bulk({ action: 'delete' });
  expect((await list(project)).ids).toEqual(['TC-3']);
});

test('bulk_foreignIdTagOverflowOrTooManyIds_changesNothing', async () => {
  const project = await newProject('Bulk atomic');
  const full = await create(project, 'TC-1', { tags: Array.from({ length: 20 }, (_, i) => `t${i}`) });
  const plain = await create(project, 'TC-2');
  const elsewhere = await create(projectId, 'TC-ELSEWHERE');
  const bulk = async (data: object) => (await admin.post(`projects/${project}/test-cases/bulk`, { data })).status();

  expect(await bulk({ action: 'delete', ids: [plain.id, elsewhere.id] })).toBe(404);
  expect(await bulk({ action: 'addTags', ids: [plain.id, full.id], tags: ['extra'] })).toBe(400);
  expect(await bulk({ action: 'delete', ids: Array.from({ length: 201 }, (_, i) => `id-${i}`) })).toBe(400);
  expect(await bulk({ action: 'delete', ids: [] })).toBe(400);
  expect(await bulk({ action: 'explode', ids: [plain.id] })).toBe(400);

  expect((await list(project)).ids).toEqual(['TC-2', 'TC-1']);
  expect((await prisma.testCase.findUniqueOrThrow({ where: { id: plain.id } })).tags).toEqual([]);
});

// ---------- Design hints ----------

test('lint_weakAndDuplicateTestCases_returnsHintsPerTestCase', async () => {
  const project = await newProject('Lint');
  const weak = await create(project, 'TC-1', { title: 'User can reset password' });
  await create(project, 'TC-2', { title: 'user can reset PASSWORD!' });

  const body = await (await viewer.get(`projects/${project}/test-cases/lint`)).json();
  const single = await (await viewer.get(`test-cases/${weak.id}/lint`)).json();

  expect(body.analyzed).toBe(2);
  expect(body.results).toHaveLength(2);
  expect(single.hints.map((h: { rule: string }) => h.rule)).toEqual(['NO_STEPS', 'NO_REQUIREMENT', 'DUPLICATE_TITLE']);
});

// ---------- CSV ----------

test('import_dryRunThenCommit_previewsWithoutWritingThenCreatesAll', async () => {
  const project = await newProject('Import');
  const csv = '\uFEFFID,Title,Priority,Tags,Step Action,Expected Result\r\nTC-007,"Login, valid",high,smoke,"Open\npage",Form shown\r\n,,,,Submit,Dashboard shown\r\n,No id,,,,\r\n';

  const preview = await importCsv(admin, project, csv);
  expect(preview.status()).toBe(200);
  expect(await preview.json()).toMatchObject({
    total: 2, valid: 2, created: 0, errors: [],
    rows: [{ line: 2, tcId: 'TC-007', title: 'Login, valid', stepCount: 2 }, { tcId: 'TC-008', priority: 'MEDIUM', stepCount: 0 }],
  });
  expect((await list(project)).ids).toEqual([]);

  const commit = await importCsv(engineer, project, csv, false);
  expect(commit.status()).toBe(201);
  expect((await commit.json()).created).toBe(2);
  expect((await list(project)).ids).toEqual(['TC-007', 'TC-008']);
  const steps = await prisma.testStep.findMany({ where: { testCase: { projectId: project } }, orderBy: { stepNumber: 'asc' } });
  expect(steps.map((s) => [s.stepNumber, s.action])).toEqual([[1, 'Open\npage'], [2, 'Submit']]);
});

test('import_oneBadRow_commitCreatesNothing', async () => {
  const project = await newProject('Import bad');

  const res = await importCsv(admin, project, 'Title,Priority\nGood,HIGH\nBad,URGENT\n', false);

  expect(res.status()).toBe(400);
  const body = await res.json();
  expect(body.error).toBe('The file has errors. Nothing was imported.');
  expect(body.report).toMatchObject({ total: 2, valid: 1, created: 0, errors: [{ line: 3, column: 'Priority' }] });
  expect((await list(project)).ids).toEqual([]);
});

test('import_tooLargeEmptyOrWrongType_isRejected', async () => {
  expect((await importCsv(admin, projectId, `Title\n${'x'.repeat(1024 * 1024)}`)).status()).toBe(413);
  expect((await (await importCsv(admin, projectId, '')).json()).errors[0].message).toBe('The file is empty');
  expect((await importCsv(admin, projectId, '', false)).status()).toBe(400);
  expect((await admin.post(`projects/${projectId}/test-cases/import`, { data: { csv: 'Title' } })).status()).toBe(400);
});

test('export_hostileContent_isEscapedAndRoundTripsIntoAnotherProject', async () => {
  const source = await newProject('Export');
  const target = await newProject('Export target');
  await create(source, 'TC-1', {
    title: '=HYPERLINK("http://evil.example","x")', description: '@a\n\n"b", c', tags: ['smoke', 'v1'],
    steps: [{ action: '-1, "x"', expectedResult: "'=1" }, { action: 'two\nlines', expectedResult: 'ok => fine' }],
  });
  await create(source, 'TC-2', { priority: 'LOW' });

  const res = await viewer.get(`projects/${source}/test-cases/export`);
  expect(res.headers()['content-type']).toContain('text/csv');
  expect(res.headers()['content-disposition']).toContain('attachment');
  const csv = (await res.body()).toString('utf8');
  expect(csv).toContain(`"'=HYPERLINK(`);
  expect((await importCsv(admin, target, csv, false)).status()).toBe(201);

  const load = async (project: string) =>
    (await prisma.testCase.findMany({ where: { projectId: project }, include: { steps: { orderBy: { stepNumber: 'asc' } } }, orderBy: { tcId: 'asc' } })).map(
      ({ tcId, title, description, priority, tags, steps }) => ({ tcId, title, description, priority, tags, steps: steps.map((s) => [s.action, s.expectedResult]) }),
    );
  expect(await load(target)).toEqual(await load(source));
  const filtered = await (await viewer.get(`projects/${source}/test-cases/export?priority=LOW`)).text();
  expect(filtered).not.toContain('TC-1');
});

// ---------- RBAC and tenancy ----------

test('writes_asViewer_return403', async () => {
  const { id } = await create(projectId, 'TC-RBAC');
  const responses = await Promise.all([
    viewer.patch(`test-cases/${id}`, { data: {} }),
    viewer.delete(`test-cases/${id}`),
    viewer.post(`test-cases/${id}/duplicate`),
    viewer.post(`projects/${projectId}/test-cases/bulk`, { data: {} }),
    importCsv(viewer, projectId, 'Title\na'),
  ]);
  expect(responses.map((r) => r.status())).toEqual([403, 403, 403, 403, 403]);
});

test('everyEndpoint_fromAnotherOrganization_returns404', async () => {
  const { id, updatedAt } = await create(projectId, 'TC-TENANT');
  const project = `projects/${projectId}/test-cases`;
  const responses = await Promise.all([
    other.patch(`test-cases/${id}`, { data: { updatedAt, title: 'x' } }),
    other.delete(`test-cases/${id}`),
    other.post(`test-cases/${id}/duplicate`),
    other.get(`test-cases/${id}/history`),
    other.get(`test-cases/${id}/lint`),
    other.post(`${project}/bulk`, { data: { action: 'delete', ids: [id] } }),
    importCsv(other, projectId, 'Title\na', false),
    other.get(`${project}/export`),
    other.get(`${project}/tags`),
    other.get(`${project}/lint`),
  ]);
  expect(responses.map((r) => r.status())).toEqual(Array(10).fill(404));
  expect((await anon.delete(`test-cases/${id}`)).status()).toBe(401);
  expect((await admin.get(`test-cases/${id}`)).status()).toBe(200);
});
