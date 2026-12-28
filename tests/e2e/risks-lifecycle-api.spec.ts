import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { prisma, type Role } from '@proofloop/prisma';

/**
 * Risk Analysis API: detail, edit, delete, status workflow, history, register filters and paging,
 * summary, requirement exposure and CSV export.
 */

const API = `${API_ORIGIN}/api/`;
const runId = Date.now();
const ORG_PREFIX = `E2E RiskLifecycle ${runId}`;
const MITIGATED = { status: 'MITIGATED', mitigation: 'Failover', residualProbability: 1, residualImpact: 5 };

test.describe.configure({ mode: 'serial' });

let anon: APIRequestContext;
let admin: APIRequestContext;
let engineer: APIRequestContext;
let viewer: APIRequestContext;
let other: APIRequestContext;
let orgId: string;
let otherProjectId: string;

interface Seed {
  projectId: string;
  moduleId: string;
  requirementId: string;
}

async function register(tag: string) {
  const res = await anon.post('auth/register', {
    data: {
      email: `e2e-risklife-${tag}-${runId}@example.com`,
      password: 'Passw0rd!',
      firstName: 'E2E',
      lastName: tag,
      organizationName: `${ORG_PREFIX} ${tag}`,
    },
  });
  expect(res.status()).toBe(201);
  const { user, token } = await res.json();
  return { id: user.id as string, organizationId: user.organizationId as string, token: token as string };
}

const client = (token: string) =>
  request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });

async function member(role: Role) {
  const user = await register(role.toLowerCase());
  await prisma.user.update({ where: { id: user.id }, data: { role, organizationId: orgId } });
  return client(user.token);
}

/** Each test works in its own project, so counts do not depend on other tests. */
async function seedProject(name: string, api = admin): Promise<Seed> {
  const projectId = (await (await api.post('projects', { data: { name } })).json()).id;
  const moduleId = (await (await api.post(`projects/${projectId}/modules`, { data: { name: 'Payments' } })).json()).id;
  return { projectId, moduleId, requirementId: await seedRequirement(moduleId, 'REQ-1', api) };
}

async function seedRequirement(moduleId: string, reqId: string, api = admin): Promise<string> {
  const res = await api.post(`modules/${moduleId}/requirements`, {
    data: { reqId, title: `${reqId} title`, description: 'd', priority: 'HIGH', businessCriticality: 'CRITICAL' },
  });
  expect(res.status()).toBe(201);
  return (await res.json()).id;
}

async function seedRisk(requirementId: string, title: string, probability: number, impact: number, api = admin): Promise<string> {
  const res = await api.post(`requirements/${requirementId}/risks`, { data: { title, description: 'd', probability, impact } });
  expect(res.status()).toBe(201);
  return (await res.json()).id;
}

const titles = (risks: Array<{ title: string }>) => risks.map((risk) => risk.title);

test.beforeAll(async () => {
  anon = await request.newContext({ baseURL: API });
  const a = await register('admin');
  orgId = a.organizationId;
  admin = await client(a.token);
  engineer = await member('QA_ENGINEER');
  viewer = await member('VIEWER');
  other = await client((await register('other')).token);
  otherProjectId = (await seedProject('Other org project', other)).projectId;
});

test.afterAll(async () => {
  await Promise.all([anon, admin, engineer, viewer, other].map((context) => context?.dispose()));
  await prisma.organization.deleteMany({ where: { name: { startsWith: ORG_PREFIX } } });
  await prisma.$disconnect();
});

test('updateRisk_clientSendsScoreAndLevel_serverRecomputesBoth', async () => {
  const { requirementId } = await seedProject('Update');
  const id = await seedRisk(requirementId, 'Outage', 4, 5);

  const res = await engineer.patch(`risks/${id}`, { data: { impact: 1, riskScore: 25, level: 'CRITICAL' } });

  expect(res.status()).toBe(200);
  expect(await res.json()).toMatchObject({ probability: 4, impact: 1, riskScore: 4, level: 'LOW', title: 'Outage' });
  const detail = await (await viewer.get(`risks/${id}`)).json();
  expect(detail).toMatchObject({
    riskScore: 4,
    status: 'OPEN',
    residualScore: null,
    requirement: { reqId: 'REQ-1' },
    module: { name: 'Payments' },
  });
});

test('updateRisk_invalidFieldsOrRules_returns400WithFieldMessage', async () => {
  const { requirementId } = await seedProject('Validation');
  const id = await seedRisk(requirementId, 'Outage', 2, 2);
  const cases: Array<[object, string]> = [
    [{ title: ' ' }, 'title'],
    [{ probability: 6 }, 'probability'],
    [{ status: 'DONE' }, 'status'],
    [{ status: 'MITIGATED' }, 'mitigation'],
    [{ status: 'MITIGATED', mitigation: 'x' }, 'residualProbability'],
    [{ residualProbability: 3, residualImpact: 3 }, 'residualProbability'],
    [{ residualImpact: 1 }, 'residualProbability'],
  ];

  for (const [data, field] of cases) {
    const res = await admin.patch(`risks/${id}`, { data });

    expect(res.status(), JSON.stringify(data)).toBe(400);
    expect(Object.keys((await res.json()).details), JSON.stringify(data)).toEqual([field]);
  }
});

test('updateRisk_acceptAsEngineer_returns403AndLeadSucceeds', async () => {
  const { requirementId } = await seedProject('Accept');
  const id = await seedRisk(requirementId, 'Outage', 3, 3);

  const denied = await engineer.patch(`risks/${id}`, { data: { status: 'ACCEPTED' } });
  const accepted = await admin.patch(`risks/${id}`, { data: { status: 'ACCEPTED' } });
  const rescored = await engineer.patch(`risks/${id}`, { data: { probability: 5 } });

  expect(denied.status()).toBe(403);
  expect(accepted.status()).toBe(200);
  expect(rescored.status()).toBe(403);
});

test('updateRisk_conflictingConcurrentEdits_neverStoreResidualAboveInherent', async () => {
  const { requirementId } = await seedProject('Concurrency');
  const id = await seedRisk(requirementId, 'Outage', 5, 5);

  const results = await Promise.all([
    admin.patch(`risks/${id}`, { data: { probability: 1, impact: 1 } }),
    engineer.patch(`risks/${id}`, { data: { residualProbability: 5, residualImpact: 5 } }),
  ]);

  expect(results.map((res) => res.status()).sort()).toEqual([200, 400]);
  const stored = await prisma.risk.findUniqueOrThrow({ where: { id } });
  expect((stored.residualProbability ?? 0) * (stored.residualImpact ?? 0)).toBeLessThanOrEqual(stored.riskScore);
});

test('riskHistory_afterEditAndNoOp_listsRealChangesNewestFirst', async () => {
  const { requirementId } = await seedProject('History');
  const id = await seedRisk(requirementId, 'Outage', 5, 5);
  await engineer.patch(`risks/${id}`, { data: MITIGATED });
  await engineer.patch(`risks/${id}`, { data: MITIGATED });

  const history = await (await viewer.get(`risks/${id}/history`)).json();

  expect(history.map((entry: { action: string }) => entry.action)).toEqual(['risk.status_changed', 'risk.created']);
  expect(history[0].details.changes.status).toEqual({ from: 'OPEN', to: 'MITIGATED' });
  expect(history[0].user).toMatchObject({ lastName: 'qa_engineer' });
  expect(history[0].user.email).toBeUndefined();
});

test('deleteRisk_asEngineer_removesRiskAndKeepsAuditEntry', async () => {
  const { requirementId, projectId } = await seedProject('Delete');
  const id = await seedRisk(requirementId, 'Obsolete', 1, 1);

  const first = await engineer.delete(`risks/${id}`);
  const second = await engineer.delete(`risks/${id}`);

  expect([first.status(), second.status()]).toEqual([204, 404]);
  expect((await admin.get(`risks/${id}`)).status()).toBe(404);
  const audit = await prisma.auditLog.findMany({ where: { entityId: id, action: 'risk.deleted' } });
  expect(audit).toHaveLength(1);
  expect(audit[0]).toMatchObject({ projectId, organizationId: orgId, details: { title: 'Obsolete' } });
});

test('riskEndpoints_viewerOtherOrgAndAnonymous_getExactStatus', async () => {
  const { projectId, requirementId } = await seedProject('Access');
  const id = await seedRisk(requirementId, 'Outage', 2, 2);
  const reads = [`risks/${id}`, `risks/${id}/history`, ...['', '/summary', '/exposure', '/export'].map((path) => `projects/${projectId}/risks${path}`)];

  for (const path of reads) {
    expect((await viewer.get(path)).status(), path).toBe(200);
    expect((await other.get(path)).status(), path).toBe(404);
    expect((await anon.get(path)).status(), path).toBe(401);
  }
  expect((await viewer.patch(`risks/${id}`, { data: { title: 'x' } })).status()).toBe(403);
  expect((await viewer.delete(`risks/${id}`)).status()).toBe(403);
  expect((await other.patch(`risks/${id}`, { data: { title: 'x' } })).status()).toBe(404);
  expect((await other.delete(`risks/${id}`)).status()).toBe(404);
  expect((await prisma.risk.findUniqueOrThrow({ where: { id } })).title).toBe('Outage');
});

test('listRisks_filtersSortAndPaging_returnMatchingRowsAndTotal', async () => {
  const { projectId, moduleId, requirementId } = await seedProject('Filters');
  const second = (await (await admin.post(`projects/${projectId}/modules`, { data: { name: 'Refunds' } })).json()).id;
  const refundReq = await seedRequirement(second, 'REQ-2');
  await seedRisk(requirementId, 'Load at 100% capacity', 5, 5);
  await seedRisk(requirementId, 'Load at 100 users', 3, 4);
  const closedId = await seedRisk(refundReq, 'Late refund', 1, 2);
  await admin.patch(`risks/${closedId}`, { data: { status: 'CLOSED' } });
  const list = async (query: string) => titles(await (await viewer.get(`projects/${projectId}/risks?${query}`)).json());

  expect(await list('level=CRITICAL,HIGH')).toEqual(['Load at 100% capacity', 'Load at 100 users']);
  expect(await list('status=CLOSED')).toEqual(['Late refund']);
  expect(await list(`moduleId=${moduleId}&level=HIGH`)).toEqual(['Load at 100 users']);
  expect(await list('probability=5&impact=5')).toEqual(['Load at 100% capacity']);
  expect(await list('q=req-2')).toEqual(['Late refund']);
  expect(await list(`q=${encodeURIComponent('100%')}`)).toEqual(['Load at 100% capacity']);
  expect(await list('sort=title&order=asc')).toEqual(['Late refund', 'Load at 100 users', 'Load at 100% capacity']);

  const page = await viewer.get(`projects/${projectId}/risks?limit=1&offset=1`);
  expect(page.headers()['x-total-count']).toBe('3');
  expect(titles(await page.json())).toEqual(['Load at 100 users']);
  expect((await viewer.get(`projects/${projectId}/risks?status=DONE`)).status()).toBe(400);
});

/** Runs a test case through one cycle per result, oldest first. */
async function seedResults(projectId: string, requirementId: string, tcId: string, results: string[]) {
  const testCase = await prisma.testCase.create({
    data: { tcId, title: tcId, priority: 'HIGH', testType: 'UI', automationStatus: 'MANUAL', projectId, requirementId },
  });
  for (const [index, status] of results.entries()) {
    const cycle = await prisma.testCycle.create({ data: { cycleId: `${tcId}-${index}`, name: 'Cycle', projectId } });
    await prisma.testExecution.create({
      data: { status, testCycleId: cycle.id, testCaseId: testCase.id, executedAt: new Date(Date.UTC(2026, 0, index + 1)) },
    });
  }
}

test('summaryAndExposure_mixedProject_reflectStatusResidualAndLatestResults', async () => {
  const { projectId, moduleId, requirementId } = await seedProject('Summary');
  const failingReq = await seedRequirement(moduleId, 'REQ-2');
  const fixedReq = await seedRequirement(moduleId, 'REQ-3');
  const mitigatedId = await seedRisk(requirementId, 'Mitigated', 5, 5);
  await admin.patch(`risks/${mitigatedId}`, { data: MITIGATED });
  await seedRisk(failingReq, 'Failing', 4, 5);
  await seedRisk(fixedReq, 'Fixed', 2, 5);
  await seedResults(projectId, failingReq, 'TC-FAIL', ['PASSED', 'FAILED', 'BLOCKED']);
  await seedResults(projectId, fixedReq, 'TC-FIXED', ['FAILED', 'PASSED']);

  const summary = await (await viewer.get(`projects/${projectId}/risks/summary`)).json();
  const exposure = await (await viewer.get(`projects/${projectId}/risks/exposure`)).json();

  expect(summary).toMatchObject({ activeRisks: 3, inherentTotal: 55, residualTotal: 35 });
  expect(titles(summary.withoutTestCase.items)).toEqual(['Mitigated']);
  expect(titles(summary.withFailingTests.items)).toEqual(['Failing']);
  expect(summary.withFailingTests.items[0].failedTestCases[0].tcId).toBe('TC-FAIL');
  expect(exposure.map((row: { reqId: string; exposure: number }) => [row.reqId, row.exposure])).toEqual([
    ['REQ-2', 16],
    ['REQ-3', 4],
    ['REQ-1', 1],
  ]);
});

test('exportRisks_formulaTitle_isNeutralisedAndFiltersApply', async () => {
  const { projectId, requirementId } = await seedProject('Export');
  await seedRisk(requirementId, '=HYPERLINK("http://evil.example")', 5, 5);
  await seedRisk(requirementId, 'Minor', 1, 1);

  const res = await viewer.get(`projects/${projectId}/risks/export?level=CRITICAL`);

  expect(res.headers()['content-type']).toContain('text/csv');
  expect(res.headers()['content-disposition']).toContain('risk-register.csv');
  const lines = (await res.text()).trim().split('\r\n');
  expect(lines).toHaveLength(2);
  expect(lines[1].startsWith(`"'=HYPERLINK(""http://evil.example"")",d,REQ-1`)).toBe(true);
});

test('summary_otherOrgProject_isNotVisibleToAdmin', async () => {
  expect((await admin.get(`projects/${otherProjectId}/risks/summary`)).status()).toBe(404);
});
