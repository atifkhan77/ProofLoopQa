import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { prisma, type Prisma, type Role } from '@proofloop/prisma';

/** Root Cause Analyzer API: classification of stored errors, reads vs. analysis, clusters, comparison. */

const API = `${API_ORIGIN}/api/`;
const runId = Date.now();
const ORG_PREFIX = `E2E RootCause ${runId}`;
const REFUSED = 'Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:5173/login';

let anon: APIRequestContext;
let admin: APIRequestContext;
let engineer: APIRequestContext;
let viewer: APIRequestContext;
let other: APIRequestContext;
let orgId: string;
let nextRun = 1;

async function register(tag: string) {
  const res = await anon.post('auth/register', {
    data: { email: `e2e-rootcause-${tag}-${runId}@example.com`, password: 'Passw0rd!', firstName: 'R', lastName: tag, organizationName: `${ORG_PREFIX} ${tag}` },
  });
  expect(res.status()).toBe(201);
  const { token, user } = (await res.json()) as { token: string; user: { id: string; organizationId: string } };
  const ctx = await request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
  return { ctx, ...user };
}

async function member(role: Role) {
  const user = await register(role.toLowerCase());
  await prisma.user.update({ where: { id: user.id }, data: { role, organizationId: orgId } });
  return user.ctx;
}

async function newSuite() {
  const res = await admin.post('projects', { data: { name: 'Root cause' } });
  expect(res.status()).toBe(201);
  const projectId: string = (await res.json()).id;
  const suite = await prisma.automationProject.create({ data: { name: 'Suite', projectId } });
  return { projectId, suiteId: suite.id };
}

async function newDefect(projectId: string, over: Record<string, unknown> = {}) {
  const res = await admin.post(`projects/${projectId}/defects`, {
    data: { title: 'Checkout fails', description: 'API returns 504 Gateway Timeout', severity: 'HIGH', ...over },
  });
  expect(res.status()).toBe(201);
  return res.json();
}

type RunData = Partial<Prisma.AutomationExecutionUncheckedCreateInput>;
const newRun = (suiteId: string, data: RunData = {}) => {
  const n = nextRun++;
  return prisma.automationExecution.create({
    data: { runId: `RUN-${n}`, status: 'FAILED', trigger: 'MANUAL', automationProjectId: suiteId, createdAt: new Date(Date.UTC(2026, 0, 1, 0, n)), ...data },
  });
};
const failed = (title: string, error?: string) => ({ title, file: 'login.spec.ts', project: 'chromium', status: 'failed', durationMs: 5, ...(error ? { error } : {}) });
const passed = (title: string) => ({ title, file: 'login.spec.ts', project: 'chromium', status: 'passed', durationMs: 5 });
const runUrl = (id: string) => `automation/executions/${id}/root-cause`;

test.beforeAll(async () => {
  anon = await request.newContext({ baseURL: API });
  const a = await register('admin');
  admin = a.ctx;
  orgId = a.organizationId;
  engineer = await member('QA_ENGINEER');
  viewer = await member('VIEWER');
  other = (await register('other')).ctx;
});

test.afterAll(async () => {
  await Promise.all([anon, admin, engineer, viewer, other].map((ctx) => ctx?.dispose()));
  const orgs = { name: { startsWith: ORG_PREFIX } };
  await prisma.defect.deleteMany({ where: { project: { organization: orgs } } });
  await prisma.organization.deleteMany({ where: orgs });
  await prisma.$disconnect();
});

test('analyseDefect_whileSomeoneEditsIt_causesNoFalseConflict', async () => {
  const { projectId } = await newSuite();
  const defect = await newDefect(projectId);

  const analysed = await engineer.post(`defects/${defect.id}/root-cause`);
  const edit = await admin.patch(`defects/${defect.id}`, { data: { title: 'Edited', updatedAt: defect.updatedAt } });

  expect(analysed.status()).toBe(200);
  expect(edit.status()).toBe(200);
});

test('analyseDefect_withStatusCodeInText_storesResultAndAudits', async () => {
  const { projectId } = await newSuite();
  const defect = await newDefect(projectId);

  const body = await (await engineer.post(`defects/${defect.id}/root-cause`, { data: {} })).json();

  expect(body).toMatchObject({ defectId: defect.id, bugId: defect.bugId, cached: false, warning: null });
  expect(body.analysis).toMatchObject({ category: 'HTTP_SERVER_ERROR', confidence: 'MEDIUM', source: 'RULE_BASED', model: null });
  const stored = await prisma.defect.findUniqueOrThrow({ where: { id: defect.id } });
  expect(stored.rootCauseHypothesis).toBe(body.hypothesis);
  expect(stored.rootCauseAnalysis).toEqual(body.analysis);
  const audit = await prisma.auditLog.findMany({ where: { entityId: defect.id, action: 'defect.root_cause_analysed' } });
  expect(audit).toHaveLength(1);
  expect(audit[0].details).toMatchObject({ category: 'HTTP_SERVER_ERROR', source: 'RULE_BASED' });
});

test('analyseRun_withResults_quotesTheRealErrorAndMasksSecrets', async () => {
  const { suiteId } = await newSuite();
  const run = await newRun(suiteId, { failedCount: 1, results: [failed('Login works', `${REFUSED}\npassword=test-fake-pw`), passed('Home')] });

  const res = await engineer.post(runUrl(run.id));

  const body = await res.json();
  expect(body).toMatchObject({ executionId: run.id, runId: run.runId, status: 'FAILED' });
  expect(body.analysis).toMatchObject({ category: 'NETWORK', confidence: 'HIGH' });
  expect(body.analysis.failures[0]).toMatchObject({ title: 'Login works', file: 'login.spec.ts', evidence: { source: 'TEST_ERROR' } });
  expect(body.analysis.failures[0].evidence.excerpt).toContain('ERR_CONNECTION_REFUSED');
  expect(JSON.stringify(body)).not.toContain('test-fake-pw');
});

test('analyseRun_failedBeforeAnyTest_readsTheLog', async () => {
  const { suiteId } = await newSuite();
  const run = await newRun(suiteId, { results: [], logs: '[runner] Docker is not available on the worker host. Start Docker and retry.' });

  const { analysis } = await (await engineer.post(runUrl(run.id))).json();

  expect(analysis).toMatchObject({ category: 'INFRASTRUCTURE', confidence: 'HIGH' });
});

test('analyseRun_withoutData_answersUnknownAndWhatIsMissing', async () => {
  const { suiteId } = await newSuite();
  const run = await newRun(suiteId, { failedCount: 2 });

  const { analysis } = await (await engineer.post(runUrl(run.id))).json();

  expect(analysis).toMatchObject({ category: 'UNKNOWN', confidence: 'LOW', failures: [] });
  expect(analysis.missing).toHaveLength(2);
});

test('analyseRun_thatHasNotFailed_returns409', async () => {
  const { suiteId } = await newSuite();

  for (const status of ['PASSED', 'PENDING', 'RUNNING', 'CANCELLED']) {
    const run = await newRun(suiteId, { status });
    const responses = [await engineer.get(runUrl(run.id)), await engineer.post(runUrl(run.id)), await viewer.get(`${runUrl(run.id)}/comparison`)];
    expect(responses.map((res) => res.status()), status).toEqual([409, 409, 409]);
    expect((await prisma.automationExecution.findUniqueOrThrow({ where: { id: run.id } })).rootCauseHypothesis).toBeNull();
  }
});

test('get_storedAnalysis_isNeverReplacedAndRefreshNeedsPost', async () => {
  const { suiteId } = await newSuite();
  const run = await newRun(suiteId, { results: [failed('a', REFUSED)] });
  const denied = await viewer.get(runUrl(run.id));

  const first = await (await engineer.get(runUrl(run.id))).json();
  const second = await (await viewer.get(`ai/root-cause/execution/${run.id}`)).json();
  const refresh = await engineer.get(`${runUrl(run.id)}?refresh=true`);

  expect(denied.status()).toBe(403);
  expect(first.cached).toBe(false);
  expect(second.cached).toBe(true);
  expect(second.analysis).toEqual(first.analysis);
  expect(refresh.status()).toBe(405);
  expect(refresh.headers().allow).toBe('POST');
});

test('get_resultOfAnOlderVersion_returnsTheTextWithoutAnalysis', async () => {
  const { suiteId } = await newSuite();
  const run = await newRun(suiteId, { rootCauseHypothesis: 'Old text' });

  const body = await (await viewer.get(runUrl(run.id))).json();

  expect(body).toMatchObject({ hypothesis: 'Old text', analysis: null, cached: true });
});

test('analyse_withAiButNoProvider_fallsBackWithAWarning', async () => {
  const { projectId } = await newSuite();
  const defect = await newDefect(projectId);

  const res = await engineer.post(`defects/${defect.id}/root-cause`, { data: { useAi: true } });

  const body = await res.json();
  expect(res.status()).toBe(200);
  expect(body.warning).toMatch(/rule-based/);
  expect(body.analysis.source).toBe('RULE_BASED');
  expect(res.headers()).toHaveProperty('ratelimit'); // only AI calls count against the generation budget
  expect((await engineer.post(`defects/${defect.id}/root-cause`)).headers()).not.toHaveProperty('ratelimit');
});

test('clusters_sameErrorOverRuns_isOneFlakyCluster', async () => {
  const { projectId, suiteId } = await newSuite();
  const first = await newRun(suiteId, { results: [failed('a', `${REFUSED}\ntoken=test-fake-token`)] });
  await newRun(suiteId, { status: 'PASSED', results: [passed('a')] });
  const last = await newRun(suiteId, { results: [failed('a', `${REFUSED.replace('5173', '5201')}\ntoken=other`), failed('b')] });
  await newRun(suiteId, { status: 'RUNNING' });

  const body = await (await viewer.get(`projects/${projectId}/root-cause/clusters`)).json();
  const newestOnly = await (await viewer.get(`projects/${projectId}/root-cause/clusters?runs=1`)).json();

  expect(body).toMatchObject({ analysedRuns: 3, failedRuns: 2, totalClusters: 2 });
  expect(body.clusters[0]).toMatchObject({
    category: 'NETWORK',
    occurrences: 2,
    runCount: 2,
    behaviour: 'FLAKY',
    firstSeen: first.createdAt.toISOString(),
    lastSeen: last.createdAt.toISOString(),
  });
  expect(body.clusters[0].runs.map((run: { executionId: string }) => run.executionId)).toEqual([last.id, first.id]);
  expect(JSON.stringify(body)).not.toContain('test-fake-token');
  expect(newestOnly.analysedRuns).toBe(1);
});

test('comparison_withEarlierPass_showsNewFailuresDurationAndEnvironment', async () => {
  const { projectId, suiteId } = await newSuite();
  const environment = await prisma.projectEnvironment.create({ data: { name: 'Staging', projectId } });
  const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second));
  const alone = await newRun(suiteId);
  const pass = await newRun(suiteId, { status: 'PASSED', startTime: at(0), endTime: at(10), results: [passed('a'), passed('b')] });
  const run = await newRun(suiteId, { environmentId: environment.id, startTime: at(0), endTime: at(20), results: [failed('a', 'x')] });

  const body = await (await viewer.get(`${runUrl(run.id)}/comparison`)).json();
  const without = await (await viewer.get(`${runUrl(alone.id)}/comparison`)).json();

  expect(body).toMatchObject({
    baseline: { executionId: pass.id },
    newFailures: [{ title: 'a', previousStatus: 'passed' }],
    notRunCount: 1,
    duration: { currentMs: 20_000, baselineMs: 10_000, changePercent: 100 },
    environment: { changed: true, current: 'Staging', baseline: null },
  });
  expect(without.baseline).toBeNull();
});

test('failedRuns_areListedNewestFirstWithoutLogs', async () => {
  const { projectId, suiteId } = await newSuite();
  await newRun(suiteId, { logs: 'x' });
  await newRun(suiteId, { status: 'PASSED' });
  const newest = await newRun(suiteId);

  const res = await viewer.get(`projects/${projectId}/root-cause/failed-runs?limit=1`);

  const items = await res.json();
  expect(res.headers()['x-total-count']).toBe('2');
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ id: newest.id, automationProject: { name: 'Suite' } });
  expect(items[0]).not.toHaveProperty('logs');
});

test('invalidInput_returns400', async () => {
  const { projectId } = await newSuite();
  const defect = await newDefect(projectId);

  const statuses = [
    await engineer.post(`defects/${defect.id}/root-cause`, { data: { useAi: 'yes' } }),
    await viewer.get(`projects/${projectId}/root-cause/clusters?runs=0`),
    await viewer.get(`projects/${projectId}/root-cause/clusters?runs=101`),
    await viewer.get(`projects/${projectId}/root-cause/failed-runs?limit=x`),
  ].map((res) => res.status());

  expect(statuses).toEqual([400, 400, 400, 400]);
});

test('viewer_cannotAnalyse', async () => {
  const { projectId, suiteId } = await newSuite();
  const defect = await newDefect(projectId);
  const run = await newRun(suiteId);

  expect((await viewer.post(`defects/${defect.id}/root-cause`)).status()).toBe(403);
  expect((await viewer.post(runUrl(run.id))).status()).toBe(403);
  expect((await anon.get(runUrl(run.id))).status()).toBe(401);
});

test('otherOrganization_getsOnly404', async () => {
  const { projectId, suiteId } = await newSuite();
  const defect = await newDefect(projectId);
  const run = await newRun(suiteId);

  const responses = [
    await other.get(`defects/${defect.id}/root-cause`),
    await other.post(`defects/${defect.id}/root-cause`),
    await other.get(runUrl(run.id)),
    await other.post(runUrl(run.id)),
    await other.get(`${runUrl(run.id)}/comparison`),
    await other.get(`projects/${projectId}/root-cause/clusters`),
    await other.get(`projects/${projectId}/root-cause/failed-runs`),
  ];

  expect(responses.map((res) => res.status())).toEqual(Array(7).fill(404));
});
