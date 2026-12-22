import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { prisma, type Role } from '@proofloop/prisma';

/**
 * Module 16 API: project edit and delete (audited, leads only, tenant scoped) and the dashboard
 * summary, whose numbers must come from recorded data.
 */

const API = `${API_ORIGIN}/api/`;
const runId = Date.now();
const ORG_PREFIX = `E2E ProjLife ${runId}`;

test.describe.configure({ mode: 'serial' });

let anon: APIRequestContext;
let admin: APIRequestContext;
let lead: APIRequestContext;
let engineer: APIRequestContext;
let viewer: APIRequestContext;
let other: APIRequestContext;
let orgId: string;
let adminId: string;
let projectId: string;
let emptyProjectId: string;
let otherProjectId: string;

async function register(tag: string) {
  const res = await anon.post('auth/register', {
    data: { email: `e2e-projlife-${tag}-${runId}@example.com`, password: 'Passw0rd!', firstName: 'P', lastName: tag, organizationName: `${ORG_PREFIX} ${tag}` },
  });
  expect(res.status()).toBe(201);
  const body = (await res.json()) as { token: string; user: { id: string; organizationId: string } };
  const ctx = await request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${body.token}` } });
  return { ctx, user: body.user };
}

async function member(role: Role) {
  const { ctx, user } = await register(role.toLowerCase());
  await prisma.user.update({ where: { id: user.id }, data: { role, organizationId: orgId } });
  return ctx;
}

const createProject = async (ctx: APIRequestContext, name: string): Promise<string> => {
  const res = await ctx.post('projects', { data: { name } });
  expect(res.status()).toBe(201);
  return (await res.json()).id;
};

/** 3 requirements (1 covered, 1 blocked by a critical defect, 1 without tests) and results over 2 cycles. */
async function seedQualityData(project: string) {
  const module = await prisma.module.create({ data: { name: 'Checkout', projectId: project } });
  const requirement = (reqId: string) =>
    prisma.requirement.create({
      data: { reqId, title: reqId, description: 'd', priority: 'HIGH', businessCriticality: 'HIGH', moduleId: module.id, projectId: project },
    });
  const [covered, blocked] = [await requirement('REQ-1'), await requirement('REQ-2')];
  await requirement('REQ-3');
  await prisma.risk.create({ data: { title: 'r', description: 'd', probability: 1, impact: 1, riskScore: 1, level: 'LOW', requirementId: covered.id } });

  const testCase = (tcId: string, requirementId: string) =>
    prisma.testCase.create({ data: { tcId, title: tcId, priority: 'HIGH', testType: 'UI', automationStatus: 'MANUAL', projectId: project, requirementId } });
  const [fixed, failing, pending] = [await testCase('TC-1', covered.id), await testCase('TC-2', blocked.id), await testCase('TC-3', covered.id)];

  const defect = (bugId: string, severity: string, status: string, testCaseId?: string) =>
    prisma.defect.create({ data: { bugId, title: bugId, description: 'd', severity, status, projectId: project, reporterId: adminId, testCaseId } });
  await defect('BUG-1', 'CRITICAL', 'OPEN', failing.id);
  await defect('BUG-2', 'HIGH', 'IN_PROGRESS');
  await defect('BUG-3', 'HIGH', 'CLOSED');
  await defect('BUG-4', 'LOW', 'OPEN');

  const cycle = (cycleId: string, status: string) => prisma.testCycle.create({ data: { cycleId, name: cycleId, status, projectId: project } });
  const [old, current] = [await cycle('CYC-001', 'COMPLETED'), await cycle('CYC-002', 'IN_PROGRESS')];
  const day = (n: number) => new Date(Date.UTC(2026, 0, n));
  await prisma.testExecution.createMany({
    data: [
      { testCycleId: old.id, testCaseId: fixed.id, status: 'FAILED', executedAt: day(1) },
      { testCycleId: current.id, testCaseId: fixed.id, status: 'PASSED', executedAt: day(2) },
      { testCycleId: old.id, testCaseId: failing.id, status: 'PASSED', executedAt: day(1) },
      { testCycleId: current.id, testCaseId: failing.id, status: 'FAILED', executedAt: day(2) },
      { testCycleId: current.id, testCaseId: pending.id, status: 'PENDING' },
    ],
  });

  const automation = await prisma.automationProject.create({ data: { name: 'Smoke', projectId: project } });
  await prisma.automationExecution.create({ data: { runId: 'RUN-001', status: 'PASSED', trigger: 'MANUAL', automationProjectId: automation.id, createdAt: day(1) } });
  await prisma.automationExecution.create({ data: { runId: 'RUN-002', status: 'FAILED', trigger: 'MANUAL', automationProjectId: automation.id, createdAt: day(2) } });
}

test.beforeAll(async () => {
  anon = await request.newContext({ baseURL: API });
  const a = await register('admin');
  admin = a.ctx;
  orgId = a.user.organizationId;
  adminId = a.user.id;
  lead = await member('QA_LEAD');
  engineer = await member('QA_ENGINEER');
  viewer = await member('VIEWER');
  other = (await register('other')).ctx;

  projectId = await createProject(admin, 'Shop');
  emptyProjectId = await createProject(admin, 'Empty');
  otherProjectId = await createProject(other, 'Foreign');
  await seedQualityData(projectId);
});

test.afterAll(async () => {
  await Promise.all([anon, admin, lead, engineer, viewer, other].map((ctx) => ctx?.dispose()));
  const orgs = { name: { startsWith: ORG_PREFIX } };
  await prisma.defect.deleteMany({ where: { project: { organization: orgs } } });
  await prisma.organization.deleteMany({ where: orgs });
  await prisma.$disconnect();
});

const auditOf = (action: string, entityId: string) => prisma.auditLog.findMany({ where: { action, entityId, organizationId: orgId } });

// ---------- Dashboard ----------

test('dashboardSummary_withRecordedData_reportsTheLatestState', async () => {
  const res = await admin.get('projects/dashboard/summary');
  expect(res.status()).toBe(200);
  const { projects, totals } = await res.json();

  expect(projects.map((p: { name: string }) => p.name)).toEqual(['Empty', 'Shop']);
  expect(projects[1]).toMatchObject({
    id: projectId,
    openDefects: { critical: 1, high: 1 },
    coverage: { percent: 33, part: 1, total: 3 },
    passRate: { percent: 50, part: 1, total: 2 },
    activeCycles: 1,
    lastRun: { runId: 'RUN-002', status: 'FAILED', automationProject: 'Smoke' },
  });
  expect(totals).toMatchObject({ projects: 2, openDefects: { critical: 1, high: 1 }, passRate: { percent: 50 }, activeCycles: 1 });
});

test('dashboardSummary_projectWithoutData_hasNullRates', async () => {
  const { projects } = await (await admin.get('projects/dashboard/summary')).json();
  expect(projects[0]).toMatchObject({ id: emptyProjectId, coverage: { percent: null }, passRate: { percent: null }, lastRun: null });
});

test('dashboardSummary_otherOrganization_seesOnlyItsOwnData', async () => {
  const summary = await (await other.get('projects/dashboard/summary')).json();
  expect(summary.projects.map((p: { id: string }) => p.id)).toEqual([otherProjectId]);
  expect(summary.totals).toMatchObject({ projects: 1, openDefects: { critical: 0, high: 0 }, passRate: { percent: null } });
  expect(JSON.stringify(summary)).not.toContain(projectId);
});

test('dashboardSummary_recentActivity_isForLeadsOnly', async () => {
  for (const ctx of [admin, lead]) {
    const { recentActivity } = await (await ctx.get('projects/dashboard/summary')).json();
    expect(recentActivity.map((entry: { action: string }) => entry.action)).toContain('project.created');
  }
  for (const ctx of [engineer, viewer]) {
    const res = await ctx.get('projects/dashboard/summary');
    expect(res.status()).toBe(200);
    expect((await res.json()).recentActivity).toBeNull();
  }
});

test('dashboardSummary_withoutToken_isRejected', async () => {
  expect((await anon.get('projects/dashboard/summary')).status()).toBe(401);
});

// ---------- Module create ----------

test('createModule_byEngineer_isAudited', async () => {
  const res = await engineer.post(`projects/${emptyProjectId}/modules`, { data: { name: 'Audited' } });
  expect(res.status()).toBe(201);
  const entries = await auditOf('module.created', (await res.json()).id);
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({ projectId: emptyProjectId, details: { name: 'Audited' } });
});

test('createModule_duplicateName_leavesNoAuditEntry', async () => {
  const before = await prisma.auditLog.count({ where: { action: 'module.created', projectId: emptyProjectId } });
  expect((await engineer.post(`projects/${emptyProjectId}/modules`, { data: { name: 'Audited' } })).status()).toBe(409);
  expect(await prisma.auditLog.count({ where: { action: 'module.created', projectId: emptyProjectId } })).toBe(before);
});

// ---------- Edit ----------

test('updateProject_byLead_changesOnlySentFieldsAndIsAudited', async () => {
  const res = await lead.patch(`projects/${emptyProjectId}`, { data: { description: '  New text ' } });
  expect(res.status()).toBe(200);
  expect(await res.json()).toMatchObject({ name: 'Empty', description: 'New text' });
  const entries = await auditOf('project.updated', emptyProjectId);
  expect(entries.map((entry) => entry.details)).toEqual([{ changes: { description: { from: null, to: 'New text' } } }]);
});

test('updateProject_withoutChange_isNotAudited', async () => {
  expect((await lead.patch(`projects/${emptyProjectId}`, { data: { name: 'Empty' } })).status()).toBe(200);
  expect(await auditOf('project.updated', emptyProjectId)).toHaveLength(1);
});

test('updateProject_emptyDescription_clearsIt', async () => {
  const res = await admin.patch(`projects/${emptyProjectId}`, { data: { description: '' } });
  expect((await res.json()).description).toBeNull();
});

test('updateProject_invalidName_isRejected', async () => {
  const blank = await admin.patch(`projects/${emptyProjectId}`, { data: { name: '  ' } });
  expect(blank.status()).toBe(400);
  expect((await blank.json()).details).toEqual({ name: ['Project name is required'] });
  expect((await admin.patch(`projects/${emptyProjectId}`, { data: { name: 'x'.repeat(201) } })).status()).toBe(400);
});

// ---------- Roles and tenancy ----------

test('projectAdministration_byEngineerOrViewer_isForbidden', async () => {
  for (const ctx of [engineer, viewer]) {
    expect((await ctx.patch(`projects/${projectId}`, { data: { name: 'x' } })).status()).toBe(403);
    expect((await ctx.get(`projects/${projectId}/deletion-impact`)).status()).toBe(403);
    expect((await ctx.delete(`projects/${projectId}`)).status()).toBe(403);
  }
});

test('projectAdministration_ofOtherOrganization_isNotFound', async () => {
  expect((await other.patch(`projects/${projectId}`, { data: { name: 'x' } })).status()).toBe(404);
  expect((await other.get(`projects/${projectId}/deletion-impact`)).status()).toBe(404);
  expect((await other.delete(`projects/${projectId}`)).status()).toBe(404);
  expect((await admin.get(`projects/${projectId}`)).status()).toBe(200);
});

// ---------- Delete ----------

test('deletionImpact_countsEverythingInTheProject', async () => {
  const res = await lead.get(`projects/${projectId}/deletion-impact`);
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({
    name: 'Shop',
    counts: {
      modules: 1, requirements: 3, risks: 1, testCases: 3, testCycles: 2, defects: 4,
      automationProjects: 1, automationRuns: 2, apiCollections: 0, environments: 0, gateEvaluations: 0,
    },
  });
});

test('deleteProject_byLead_removesContentAndKeepsTheAuditEntry', async () => {
  expect((await lead.delete(`projects/${projectId}`)).status()).toBe(204);

  expect((await admin.get(`projects/${projectId}`)).status()).toBe(404);
  expect(await prisma.requirement.count({ where: { projectId } })).toBe(0);
  expect(await prisma.defect.count({ where: { projectId } })).toBe(0);
  const [entry] = await auditOf('project.deleted', projectId);
  expect(entry.details).toMatchObject({ name: 'Shop', deleted: { testCases: 3, defects: 4 } });
});

test('deleteProject_twice_isNotFoundAndAuditedOnce', async () => {
  expect((await lead.delete(`projects/${projectId}`)).status()).toBe(404);
  expect(await auditOf('project.deleted', projectId)).toHaveLength(1);
});
