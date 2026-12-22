import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { prisma, type Role } from '@proofloop/prisma';

/**
 * Module 5: edit and delete automation projects, page and filter runs, cancel runs, review and
 * approve scripts. Runs are seeded without a job, so the worker does not interfere (it leaves
 * rows younger than a minute alone).
 */

const API = `${API_ORIGIN}/api/`;
const stamp = Date.now();
const ORG_PREFIX = `E2E AutoLife ${stamp}`;
const CODE = "import { test } from '@playwright/test';\ntest('x', async () => {});\n";

test.describe.configure({ mode: 'serial' });

let anon: APIRequestContext;
let admin: APIRequestContext;
let engineer: APIRequestContext;
let viewer: APIRequestContext;
let other: APIRequestContext;
let orgId: string;
let projectId: string;
let suiteId: string;
let environmentId: string;
let scriptId: string;

async function register(tag: string) {
  const res = await anon.post('auth/register', {
    data: { email: `e2e-autolife-${tag}-${stamp}@example.com`, password: 'Passw0rd!', firstName: 'E2E', lastName: tag, organizationName: `${ORG_PREFIX} ${tag}` },
  });
  expect(res.status()).toBe(201);
  const { user, token } = await res.json();
  return { id: user.id as string, organizationId: user.organizationId as string, token: token as string };
}

const client = (token: string) => request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });

async function member(role: Role) {
  const user = await register(role.toLowerCase());
  await prisma.user.update({ where: { id: user.id }, data: { role, organizationId: orgId } });
  return client(user.token);
}

async function createSuite(name: string, repository = '') {
  const res = await admin.post(`projects/${projectId}/automation`, { data: { name, repository } });
  expect(res.status()).toBe(201);
  return (await res.json()).id as string;
}

const seedRun = (automationProjectId: string, runId: string, status: string) =>
  prisma.automationExecution.create({ data: { runId, status, trigger: 'MANUAL', automationProjectId, startTime: status === 'PENDING' ? null : new Date() } });

const auditActions = async (entityId: string) =>
  (await prisma.auditLog.findMany({ where: { entityId }, orderBy: { createdAt: 'asc' } })).map((entry) => entry.action);

test.beforeAll(async () => {
  anon = await request.newContext({ baseURL: API });
  const owner = await register('admin');
  orgId = owner.organizationId;
  admin = await client(owner.token);
  engineer = await member('QA_ENGINEER');
  viewer = await member('VIEWER');
  other = await client((await register('other')).token);
  projectId = (await (await admin.post('projects', { data: { name: 'Lifecycle' } })).json()).id;
  suiteId = await createSuite('Suite');
  environmentId = (await prisma.projectEnvironment.create({ data: { name: 'QA', projectId } })).id;
  const testCase = await prisma.testCase.create({
    data: { tcId: 'TC-001', title: 'Login', priority: 'HIGH', testType: 'UI', automationStatus: 'MANUAL', projectId },
  });
  const generated = await engineer.post(`automation/${suiteId}/scripts/generate`, { data: { testCaseId: testCase.id } });
  expect(generated.status()).toBe(201);
  scriptId = (await generated.json()).id;
});

test.afterAll(async () => {
  await Promise.all([anon, admin, engineer, viewer, other].map((c) => c?.dispose()));
  await prisma.organization.deleteMany({ where: { name: { startsWith: ORG_PREFIX } } });
  await prisma.$disconnect();
});

// ---------- Automation projects ----------

test('updateProject_someFields_changesOnlyThoseAndIsAudited', async () => {
  const id = await createSuite('Editable', 'https://github.com/acme/shop');
  const res = await engineer.patch(`automation/${id}`, { data: { name: '  Renamed ', branch: 'develop' } });
  expect(res.status()).toBe(200);
  expect(await res.json()).toMatchObject({ name: 'Renamed', branch: 'develop', repository: 'https://github.com/acme/shop' });

  const cleared = await engineer.patch(`automation/${id}`, { data: { repository: '' } });
  expect((await cleared.json()).repository).toBeNull();
  expect(await auditActions(id)).toEqual(['automation_project.created', 'automation_project.updated', 'automation_project.updated']);
});

test('updateProject_invalidInput_isRejected', async () => {
  const patch = (data: object) => admin.patch(`automation/${suiteId}`, { data });
  expect((await patch({})).status()).toBe(400);
  expect((await patch({ name: ' ' })).status()).toBe(400);
  expect((await patch({ repository: 'file:///etc/passwd' })).status()).toBe(400);
  expect((await patch({ branch: '--upload-pack=x' })).status()).toBe(400);
  const withToken = await patch({ repository: 'https://user:test-fake-token@github.com/acme/shop' });
  expect(withToken.status()).toBe(400);
  expect((await withToken.json()).details.repository).toEqual(['Remove the user name or token from the URL']);
  await createSuite('Taken');
  expect((await patch({ name: 'Taken' })).status()).toBe(409);
});

test('projectWrites_wrongRoleOrOrganization_areRefused', async () => {
  expect((await viewer.patch(`automation/${suiteId}`, { data: { name: 'V' } })).status()).toBe(403);
  expect((await viewer.delete(`automation/${suiteId}`)).status()).toBe(403);
  expect((await engineer.delete(`automation/${suiteId}`)).status()).toBe(403); // parent entity: leads only
  expect((await other.patch(`automation/${suiteId}`, { data: { name: 'X' } })).status()).toBe(404);
  expect((await other.delete(`automation/${suiteId}`)).status()).toBe(404);
  expect((await anon.delete(`automation/${suiteId}`)).status()).toBe(401);
});

test('deleteProject_withRuns_removesThemAndIsAudited', async () => {
  const id = await createSuite('Doomed');
  const run = await seedRun(id, 'RUN-001', 'PENDING');
  expect((await admin.delete(`automation/${id}`)).status()).toBe(204);
  expect((await admin.get(`automation/${id}/executions`)).status()).toBe(404);
  expect(await prisma.automationExecution.count({ where: { id: run.id } })).toBe(0);
  expect(await auditActions(id)).toContain('automation_project.deleted');
});

// ---------- Run history ----------

test('listRuns_pagedAndFiltered_returnsThePageAndTheTotal', async () => {
  const id = await createSuite('History');
  await prisma.automationExecution.createMany({
    data: Array.from({ length: 25 }, (_, i) => ({
      runId: `RUN-${String(i + 1).padStart(3, '0')}`,
      status: i % 5 === 0 ? 'FAILED' : 'PASSED',
      trigger: i < 3 ? 'CI_CD' : 'MANUAL',
      environmentId: i < 2 ? environmentId : null,
      automationProjectId: id,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
    })),
  });
  const list = async (query: string) => {
    const res = await viewer.get(`automation/${id}/executions?${query}`);
    expect(res.status()).toBe(200);
    return { total: res.headers()['x-total-count'], ids: (await res.json()).map((run: { runId: string }) => run.runId) };
  };
  expect(await list('limit=10&offset=20')).toEqual({ total: '25', ids: ['RUN-005', 'RUN-004', 'RUN-003', 'RUN-002', 'RUN-001'] });
  expect(await list('status=FAILED&limit=2')).toEqual({ total: '5', ids: ['RUN-021', 'RUN-016'] });
  expect((await list('status=FAILED,PASSED')).total).toBe('25');
  expect(await list('trigger=CI_CD')).toEqual({ total: '3', ids: ['RUN-003', 'RUN-002', 'RUN-001'] });
  expect((await list(`environmentId=${environmentId}`)).ids).toEqual(['RUN-002', 'RUN-001']);
  expect((await list('environmentId=none')).total).toBe('23');
  for (const bad of ['limit=0', 'limit=101', 'offset=-1', 'status=BOGUS', 'trigger=NIGHTLY']) {
    expect((await viewer.get(`automation/${id}/executions?${bad}`)).status(), bad).toBe(400);
  }
});

// ---------- Cancel ----------

test('cancelRun_pendingOrRunning_isCancelledAndAudited', async () => {
  for (const [runId, status] of [['RUN-901', 'PENDING'], ['RUN-902', 'RUNNING']]) {
    const run = await seedRun(suiteId, runId, status);
    const res = await engineer.post(`automation/executions/${run.id}/cancel`);
    expect(res.status()).toBe(200);
    expect(await res.json()).toMatchObject({ runId, status: 'CANCELLED', endTime: expect.any(String) });
    const [entry] = await prisma.auditLog.findMany({ where: { entityId: run.id } });
    expect(entry).toMatchObject({ action: 'automation_run.cancelled', details: { runId, previousStatus: status } });
  }
});

test('cancelRun_alreadyFinished_answers409AndKeepsTheResult', async () => {
  const run = await seedRun(suiteId, 'RUN-903', 'PASSED');
  const res = await admin.post(`automation/executions/${run.id}/cancel`);
  expect(res.status()).toBe(409);
  expect((await res.json()).error).toBe('RUN-903 has already finished and cannot be cancelled');
  expect((await prisma.automationExecution.findUniqueOrThrow({ where: { id: run.id } })).status).toBe('PASSED');
});

test('cancelRun_wrongRoleOrOrganization_isRefused', async () => {
  const run = await seedRun(suiteId, 'RUN-904', 'PENDING');
  const path = `automation/executions/${run.id}/cancel`;
  expect((await viewer.post(path)).status()).toBe(403);
  expect((await other.post(path)).status()).toBe(404);
  expect((await anon.post(path)).status()).toBe(401);
  expect((await prisma.automationExecution.findUniqueOrThrow({ where: { id: run.id } })).status).toBe('PENDING');
  expect((await admin.post(path)).status()).toBe(200);
});

// ---------- Script review ----------

test('trigger_onlyDraftScripts_isRefusedUntilOneIsApproved', async () => {
  const refused = await engineer.post(`automation/${suiteId}/executions`, { data: {} });
  expect(refused.status()).toBe(400);
  expect((await refused.json()).error).toContain('approve at least one generated script');

  const approved = await engineer.patch(`automation/scripts/${scriptId}`, { data: { code: CODE, status: 'APPROVED' } });
  expect((await approved.json()).status).toBe('APPROVED');
  const triggered = await engineer.post(`automation/${suiteId}/executions`, { data: {} });
  expect(triggered.status()).toBe(201);
  const run = await triggered.json();
  await engineer.post(`automation/executions/${run.id}/cancel`); // the result is not under test here
  expect((await auditActions(run.id))[0]).toBe('automation_run.triggered');
});

test('updateScript_approvedScriptEdited_returnsToDraftAndIsAudited', async () => {
  const patch = async (data: object) => (await engineer.patch(`automation/scripts/${scriptId}`, { data })).json();
  expect((await patch({ code: CODE })).status).toBe('APPROVED'); // unchanged content
  expect((await patch({ code: `${CODE}// edited\n` })).status).toBe('DRAFT');
  expect((await patch({ status: 'APPROVED' })).status).toBe('APPROVED');
  expect((await patch({ fileName: 'renamed.spec.ts' })).status).toBe('DRAFT');
  expect(await auditActions(scriptId)).toEqual(['script.generated', 'script.approved', 'script.approval_revoked', 'script.approved', 'script.approval_revoked']);
});

test('approveScript_changedSinceReview_answers409', async () => {
  const reviewed = (await (await viewer.get(`automation/${suiteId}/scripts`)).json())[0];
  await engineer.patch(`automation/scripts/${scriptId}`, { data: { code: `${CODE}// newer\n` } });
  const stale = await admin.patch(`automation/scripts/${scriptId}`, { data: { status: 'APPROVED', updatedAt: reviewed.updatedAt } });
  expect(stale.status()).toBe(409);
  expect((await prisma.generatedScript.findUniqueOrThrow({ where: { id: scriptId } })).status).toBe('DRAFT');
});

test('scripts_wrongRoleOrOrganization_areRefused', async () => {
  expect((await viewer.patch(`automation/scripts/${scriptId}`, { data: { status: 'APPROVED' } })).status()).toBe(403);
  expect((await other.patch(`automation/scripts/${scriptId}`, { data: { status: 'APPROVED' } })).status()).toBe(404);
  expect((await other.get(`automation/scripts/${scriptId}/download`)).status()).toBe(404);
  expect((await viewer.delete(`automation/scripts/${scriptId}`)).status()).toBe(403);
});

test('deleteScript_ownScript_isRemovedAndAudited', async () => {
  expect((await engineer.delete(`automation/scripts/${scriptId}`)).status()).toBe(204);
  expect(await auditActions(scriptId)).toContain('script.deleted');
});

test('generateScript_overTheOrganizationLimit_answers429WithoutAffectingOthers', async () => {
  // Refused with 404 before anything is generated, but every call counts (default limit: 20).
  const generate = (caller: APIRequestContext) => caller.post(`automation/${suiteId}/scripts/generate`, { data: { testCaseId: 'none' } });
  const statuses: number[] = [];
  for (let i = 0; i < 21; i++) statuses.push((await generate(other)).status());
  expect(statuses).toEqual([...Array(20).fill(404), 429]);
  expect((await generate(engineer)).status()).toBe(400);
});
