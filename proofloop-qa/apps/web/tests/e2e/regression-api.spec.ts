import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { prisma, type Role } from '@proofloop/prisma';

/** Regression Intelligence API: test cycle rules, suite selection, stability and cycle comparison. */

const API = `${API_ORIGIN}/api/`;
const runId = Date.now();
const ORG_PREFIX = `E2E Regression ${runId}`;
const DAY = 86_400_000;

test.describe.configure({ mode: 'serial' });

let anon: APIRequestContext;
let admin: APIRequestContext;
let engineer: APIRequestContext;
let viewer: APIRequestContext;
let other: APIRequestContext;
let orgId: string;
let foreign: { projectId: string; caseId: string; cycleId: string; executionId: string };

async function register(tag: string) {
  const res = await anon.post('auth/register', {
    data: {
      email: `e2e-regression-${tag}-${runId}@example.com`,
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

const client = (token: string) => request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });

async function member(role: Role) {
  const user = await register(role.toLowerCase());
  await prisma.user.update({ where: { id: user.id }, data: { role, organizationId: orgId } });
  return client(user.token);
}

/** Each test works in its own project, so counts do not depend on other tests. */
async function newProject(name: string, api = admin): Promise<string> {
  const res = await api.post('projects', { data: { name } });
  expect(res.status()).toBe(201);
  return (await res.json()).id;
}

const newCase = async (projectId: string, tcId: string, data: { priority?: string; requirementId?: string } = {}) =>
  (await prisma.testCase.create({ data: { tcId, title: `${tcId} title`, priority: 'MEDIUM', testType: 'UI', automationStatus: 'MANUAL', projectId, ...data } })).id;

const newCases = (projectId: string, count: number) =>
  Promise.all(Array.from({ length: count }, (_, index) => newCase(projectId, `TC-00${index + 1}`)));

async function newCycle(projectId: string, testCaseIds: string[], api = admin) {
  const res = await api.post(`projects/${projectId}/test-cycles`, { data: { name: 'Sprint 1', testCaseIds } });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()) as { id: string; cycleId: string };
}

interface Execution {
  id: string;
  status: string;
  updatedAt: string;
  executedAt: string | null;
  executedBy: object | null;
  testCase: { id: string; tcId: string };
}
const detail = async (cycleId: string) => (await admin.get(`test-cycles/${cycleId}`)).json();
const executionsOf = async (cycleId: string): Promise<Execution[]> => (await detail(cycleId)).executions;
const record = (id: string, data: object, api = engineer) => api.patch(`test-executions/${id}`, { data });
const setStatus = (id: string, status: string) => admin.patch(`test-cycles/${id}`, { data: { status } });

/** Stored cycles with one result each, oldest first, one per day up to yesterday. */
async function seedHistory(projectId: string, testCaseId: string, letters: string) {
  for (const [index, letter] of [...letters].entries()) {
    const executedAt = new Date(Date.now() - (letters.length - index) * DAY);
    const cycleId = `CYC-${testCaseId.slice(0, 8)}-${index}`;
    const status = letter === 'P' ? 'PASSED' : 'FAILED';
    await prisma.testCycle.create({ data: { cycleId, name: cycleId, projectId, executions: { create: { testCaseId, status, executedAt } } } });
  }
}

test.beforeAll(async () => {
  anon = await request.newContext({ baseURL: API });
  const a = await register('admin');
  orgId = a.organizationId;
  admin = await client(a.token);
  engineer = await member('QA_ENGINEER');
  viewer = await member('VIEWER');
  other = await client((await register('other')).token);
  const projectId = await newProject('Other org project', other);
  const caseId = await newCase(projectId, 'TC-001');
  const cycle = await newCycle(projectId, [caseId], other);
  const execution = await prisma.testExecution.findFirstOrThrow({ where: { testCycleId: cycle.id } });
  foreign = { projectId, caseId, cycleId: cycle.id, executionId: execution.id };
});

test.afterAll(async () => {
  await Promise.all([anon, admin, engineer, viewer, other].map((context) => context?.dispose()));
  const orgs = { name: { startsWith: ORG_PREFIX } };
  await prisma.defect.deleteMany({ where: { project: { organization: orgs } } });
  await prisma.organization.deleteMany({ where: orgs });
  await prisma.$disconnect();
});

test.describe('test cycles', () => {
  test('createCycle_afterDeletingAnOlderOne_allocatesTheNextFreeId', async () => {
    const projectId = await newProject('Ids');
    const [caseId] = await newCases(projectId, 1);
    const first = await newCycle(projectId, [caseId]);
    const second = await newCycle(projectId, [caseId]);
    expect((await admin.delete(`test-cycles/${first.id}`)).status()).toBe(204);

    const third = await newCycle(projectId, [caseId]);

    expect([first.cycleId, second.cycleId, third.cycleId]).toEqual(['CYC-001', 'CYC-002', 'CYC-003']);
  });

  test('createCycle_fourAtOnce_allSucceedWithDifferentIds', async () => {
    const projectId = await newProject('Concurrent ids');
    const [caseId] = await newCases(projectId, 1);

    const cycles = await Promise.all([1, 2, 3, 4].map(() => newCycle(projectId, [caseId])));

    expect(cycles.map(({ cycleId }) => cycleId).sort()).toEqual(['CYC-001', 'CYC-002', 'CYC-003', 'CYC-004']);
  });

  test('createCycle_repeatedOrForeignTestCases_dedupesOrRejects', async () => {
    const projectId = await newProject('Create validation');
    const [caseId] = await newCases(projectId, 1);

    const repeated = await newCycle(projectId, [caseId, caseId]);
    const mixed = await admin.post(`projects/${projectId}/test-cycles`, { data: { name: 'x', testCaseIds: [caseId, foreign.caseId] } });

    expect(await executionsOf(repeated.id)).toHaveLength(1);
    expect(mixed.status()).toBe(400);
    expect(Object.keys((await mixed.json()).details)).toEqual(['testCaseIds']);
  });

  test('addTestCases_unknownForeignOrPresent_rejectsOrReportsInsteadOfIgnoring', async () => {
    const projectId = await newProject('Add');
    const [first, second] = await newCases(projectId, 2);
    const cycle = await newCycle(projectId, [first]);
    const add = (testCaseIds: string[]) => engineer.post(`test-cycles/${cycle.id}/test-cases`, { data: { testCaseIds } });

    const rejected = [await add([second, foreign.caseId]), await add([second, 'unknown'])];
    expect(rejected.map((res) => res.status())).toEqual([400, 400]);
    expect(await executionsOf(cycle.id)).toHaveLength(1);

    const concurrent = await Promise.all([add([first, second]), add([first, second])]);
    expect(concurrent.map((res) => res.status())).toEqual([200, 200]);
    const bodies = await Promise.all(concurrent.map((res) => res.json()));
    expect(bodies.map(({ addedCount }) => addedCount).sort()).toEqual([0, 1]);
    expect(bodies.map(({ alreadyPresentCount }) => alreadyPresentCount).sort()).toEqual([1, 2]);
  });

  test('recordResult_finishedCycle_isRejectedUntilReopened', async () => {
    const projectId = await newProject('Locked');
    const [first, second] = await newCases(projectId, 2);

    for (const finished of ['COMPLETED', 'ABORTED']) {
      const cycle = await newCycle(projectId, [first]);
      const [execution] = await executionsOf(cycle.id);
      expect((await record(execution.id, { status: 'PASSED' })).status()).toBe(200);
      expect((await setStatus(cycle.id, finished)).status()).toBe(200);

      const attempts = await Promise.all([
        record(execution.id, { status: 'FAILED' }),
        engineer.post(`test-cycles/${cycle.id}/results`, { data: { status: 'FAILED', executions: [{ id: execution.id }] } }),
        engineer.post(`test-cycles/${cycle.id}/test-cases`, { data: { testCaseIds: [second] } }),
        engineer.delete(`test-cycles/${cycle.id}/test-cases/${first}`),
      ]);
      expect(attempts.map((res) => res.status()), finished).toEqual([409, 409, 409, 409]);
      expect((await executionsOf(cycle.id)).map(({ status }) => status)).toEqual(['PASSED']);

      expect((await setStatus(cycle.id, 'IN_PROGRESS')).status()).toBe(200);
      expect((await record(execution.id, { status: 'FAILED' })).status()).toBe(200);
    }
  });

  test('updateStatus_forbiddenMove_returns409AndKeepsStatus', async () => {
    const projectId = await newProject('Workflow');
    const [caseId] = await newCases(projectId, 1);
    const cycle = await newCycle(projectId, [caseId]);

    expect((await setStatus(cycle.id, 'COMPLETED')).status()).toBe(409);
    expect((await setStatus(cycle.id, 'DONE')).status()).toBe(400);

    expect(await detail(cycle.id)).toMatchObject({ status: 'PLANNED', allowedTransitions: ['IN_PROGRESS', 'ABORTED'] });
  });

  test('recordResult_staleVersion_returns409AndKeepsTheOtherResult', async () => {
    const projectId = await newProject('Concurrency');
    const [caseId] = await newCases(projectId, 1);
    const cycle = await newCycle(projectId, [caseId]);
    const [{ id, updatedAt }] = await executionsOf(cycle.id);

    const responses = await Promise.all([
      record(id, { status: 'PASSED', updatedAt }),
      record(id, { status: 'FAILED', updatedAt }, admin),
    ]);

    expect(responses.map((res) => res.status()).sort()).toEqual([200, 409]);
    const winner = await responses.find((res) => res.status() === 200)!.json();
    const [stored] = await executionsOf(cycle.id);
    expect(stored).toMatchObject({ status: winner.status, updatedAt: winner.updatedAt });
    expect((await detail(cycle.id)).status).toBe('IN_PROGRESS');
  });

  test('recordResult_resetToPending_clearsWhoAndWhen', async () => {
    const projectId = await newProject('Reset');
    const [caseId] = await newCases(projectId, 1);
    const cycle = await newCycle(projectId, [caseId]);
    const [{ id }] = await executionsOf(cycle.id);
    await record(id, { status: 'FAILED', notes: 'typo' });

    await record(id, { status: 'PENDING', notes: '' });

    expect((await executionsOf(cycle.id))[0]).toMatchObject({ status: 'PENDING', executedAt: null, executedBy: null, notes: null });
  });

  test('bulkResults_oneStaleOrMissing_savesNothing', async () => {
    const projectId = await newProject('Bulk');
    const cycle = await newCycle(projectId, await newCases(projectId, 3));
    const before = await executionsOf(cycle.id);
    const bulk = (executions: object[], api = engineer) => api.post(`test-cycles/${cycle.id}/results`, { data: { status: 'PASSED', executions } });
    const versions = before.map(({ id, updatedAt }) => ({ id, updatedAt }));
    await record(before[2].id, { status: 'FAILED' });

    const stale = await bulk(versions);
    const missing = await bulk([{ id: before[0].id }, { id: foreign.executionId }]);
    expect([stale.status(), missing.status()]).toEqual([409, 404]);
    expect((await stale.json()).conflicts).toMatchObject([{ id: before[2].id, status: 'FAILED' }]);
    expect((await executionsOf(cycle.id)).map(({ status }) => status)).toEqual(['PENDING', 'PENDING', 'FAILED']);

    const saved = await bulk(versions.slice(0, 2));
    expect(await saved.json()).toEqual({ updatedCount: 2 });
    expect((await detail(cycle.id)).stats).toMatchObject({ passedCount: 2, failedCount: 1, progress: 100, passRate: 66, executedPassRate: 66 });
  });

  test('removeTestCase_openCycle_deletesOnlyThatResult', async () => {
    const projectId = await newProject('Remove');
    const [first, second] = await newCases(projectId, 2);
    const cycle = await newCycle(projectId, [first, second]);
    const remove = () => engineer.delete(`test-cycles/${cycle.id}/test-cases/${first}`);

    expect((await remove()).status()).toBe(204);
    expect((await remove()).status()).toBe(404);

    expect((await executionsOf(cycle.id)).map(({ testCase }) => testCase.id)).toEqual([second]);
    expect(await prisma.testCase.count({ where: { id: first } })).toBe(1);
  });

  test('cloneAndRerunFailed_createPlannedCyclesWithoutResults', async () => {
    const projectId = await newProject('Copy');
    const cycle = await newCycle(projectId, await newCases(projectId, 3));
    const rows = await executionsOf(cycle.id);
    const rerun = () => engineer.post(`test-cycles/${cycle.id}/rerun-failed`);
    expect((await rerun()).status()).toBe(409);
    await record(rows[0].id, { status: 'PASSED' });
    await record(rows[1].id, { status: 'FAILED' });

    const clone = await engineer.post(`test-cycles/${cycle.id}/clone`, { data: { name: 'Sprint 2' } });
    const failedOnly = await rerun();

    expect([clone.status(), failedOnly.status()]).toEqual([201, 201]);
    const [cloned, reran] = [await clone.json(), await failedOnly.json()];
    expect(cloned).toMatchObject({ cycleId: 'CYC-002', name: 'Sprint 2', status: 'PLANNED', stats: { totalCount: 3, pendingCount: 3 } });
    expect(reran).toMatchObject({ cycleId: 'CYC-003', name: 'Sprint 1 (re-run)', stats: { totalCount: 1, pendingCount: 1 } });
    expect((await executionsOf(reran.id)).map(({ testCase }) => testCase.tcId)).toEqual(['TC-002']);
  });

  test('listCycles_withLimitAndStatus_pagesAndCounts', async () => {
    const projectId = await newProject('Paging');
    const [caseId] = await newCases(projectId, 1);
    for (let index = 0; index < 3; index++) await newCycle(projectId, [caseId]);
    const newest = (await (await viewer.get(`projects/${projectId}/test-cycles`)).json())[0];
    await setStatus(newest.id, 'ABORTED');
    const list = (query: string) => viewer.get(`projects/${projectId}/test-cycles${query}`);

    const page = await list('?limit=1&offset=1');
    const aborted = await list('?limit=5&status=ABORTED');
    const summary = await list('/summary');

    expect(page.headers()['x-total-count']).toBe('3');
    expect((await page.json()).map((cycle: { cycleId: string }) => cycle.cycleId)).toEqual(['CYC-002']);
    expect((await aborted.json()).map((cycle: { cycleId: string }) => cycle.cycleId)).toEqual(['CYC-003']);
    expect(await summary.json()).toEqual({ total: 3, byStatus: { PLANNED: 2, IN_PROGRESS: 0, COMPLETED: 0, ABORTED: 1 } });
    expect((await list('?limit=0')).status()).toBe(400);
  });

  test('mutations_everyKind_areAudited', async () => {
    const projectId = await newProject('Audit');
    const [first, second] = await newCases(projectId, 2);
    const cycle = await newCycle(projectId, [first]);
    await engineer.post(`test-cycles/${cycle.id}/test-cases`, { data: { testCaseIds: [second] } });
    const [execution] = await executionsOf(cycle.id);
    await record(execution.id, { status: 'PASSED' });
    await engineer.delete(`test-cycles/${cycle.id}/test-cases/${second}`);
    await admin.patch(`test-cycles/${cycle.id}`, { data: { name: 'Renamed' } });
    await setStatus(cycle.id, 'COMPLETED');
    await admin.delete(`test-cycles/${cycle.id}`);

    const entries = await prisma.auditLog.findMany({ where: { projectId, action: { startsWith: 'test_' } }, orderBy: { createdAt: 'asc' } });

    expect(entries.map(({ action }) => action).sort()).toEqual([
      'test_cycle.created',
      'test_cycle.deleted',
      'test_cycle.status_changed', // started by the first result
      'test_cycle.status_changed',
      'test_cycle.test_case_removed',
      'test_cycle.test_cases_added',
      'test_cycle.updated',
      'test_execution.recorded',
    ]);
  });

  test('writes_viewerAndOtherOrganization_get403And404', async () => {
    const projectId = await newProject('Access');
    const [caseId] = await newCases(projectId, 1);
    const cycle = await newCycle(projectId, [caseId]);
    const [execution] = await executionsOf(cycle.id);
    const writes = (api: APIRequestContext, ids: { projectId: string; cycleId: string; caseId: string; executionId: string }) => [
      api.post(`projects/${ids.projectId}/test-cycles`, { data: { name: 'x', testCaseIds: [ids.caseId] } }),
      api.patch(`test-cycles/${ids.cycleId}`, { data: { name: 'x' } }),
      api.post(`test-cycles/${ids.cycleId}/clone`),
      api.post(`test-cycles/${ids.cycleId}/rerun-failed`),
      api.post(`test-cycles/${ids.cycleId}/test-cases`, { data: { testCaseIds: [ids.caseId] } }),
      api.delete(`test-cycles/${ids.cycleId}/test-cases/${ids.caseId}`),
      api.post(`test-cycles/${ids.cycleId}/results`, { data: { status: 'PASSED', executions: [{ id: ids.executionId }] } }),
      api.patch(`test-executions/${ids.executionId}`, { data: { status: 'PASSED' } }),
      api.delete(`test-cycles/${ids.cycleId}`),
    ];
    const statuses = async (responses: ReturnType<typeof writes>) => new Set((await Promise.all(responses)).map((res) => res.status()));

    expect(await statuses(writes(viewer, { projectId, cycleId: cycle.id, caseId, executionId: execution.id }))).toEqual(new Set([403]));
    expect(await statuses(writes(admin, foreign))).toEqual(new Set([404]));
    expect((await engineer.delete(`test-cycles/${cycle.id}`)).status()).toBe(403);
    expect((await executionsOf(cycle.id))[0].status).toBe('PENDING');
  });
});

test.describe('regression analysis', () => {
  test('selection_riskHistoryAndDefects_coversHighRiskThenFillsByScore', async () => {
    const projectId = await newProject('Selection');
    const requirement = (name: string, risks: object[]) =>
      prisma.requirement.create({
        data: {
          reqId: name, title: name, description: 'd', priority: 'HIGH', businessCriticality: 'HIGH', projectId: projectId,
          moduleId: modules[name === 'REQ-3' ? 1 : 0].id,
          risks: { create: risks.map((risk) => ({ title: 'r', description: 'd', probability: 4, impact: 4, riskScore: 16, level: 'HIGH', ...risk })) },
        },
      });
    const modules = await Promise.all(['Core', 'Reports'].map((name) => prisma.module.create({ data: { name, projectId } })));
    const open = await requirement('REQ-1', [{}]);
    const mitigated = await requirement('REQ-2', [{ status: 'MITIGATED', residualProbability: 1, residualImpact: 4 }]);
    const calm = await requirement('REQ-3', []);
    const untested = await requirement('REQ-4', [{ riskScore: 25, probability: 5, impact: 5 }]);
    const quiet = await newCase(projectId, 'TC-001', { requirementId: open.id, priority: 'LOW' });
    const failing = await newCase(projectId, 'TC-002', { requirementId: mitigated.id, priority: 'HIGH' });
    const never = await newCase(projectId, 'TC-003', { requirementId: calm.id });
    await seedHistory(projectId, quiet, 'P');
    await seedHistory(projectId, failing, 'FFF');
    const reporterId = (await prisma.user.findFirstOrThrow({ where: { organizationId: orgId, role: 'ADMIN' } })).id;
    await prisma.defect.create({ data: { bugId: 'BUG-1', title: 'b', description: 'd', severity: 'CRITICAL', status: 'OPEN', projectId, testCaseId: failing, reporterId } });
    await prisma.defect.create({ data: { bugId: 'BUG-2', title: 'b', description: 'd', severity: 'CRITICAL', status: 'CLOSED', projectId, testCaseId: quiet, reporterId } });
    const propose = async (data: object) => {
      const res = await viewer.post(`projects/${projectId}/regression/selection`, { data });
      expect(res.status(), await res.text()).toBe(200);
      return res.json();
    };
    type Row = { tcId: string; score: number; neverRun: boolean; selectedFor: string; contributions: Array<{ factor: string; points: number }> };

    const proposal = await propose({ budget: 2 });

    expect(proposal.selected.map((row: Row) => [row.tcId, row.selectedFor])).toEqual([['TC-001', 'RISK_COVERAGE'], ['TC-002', 'SCORE']]);
    expect(proposal.coverage).toMatchObject({ highRisk: { total: 2, covered: 1, percent: 50 }, withoutTestCase: [{ id: untested.id }], overBudget: [] });
    expect(proposal.alternatives).toMatchObject([{ id: never, neverRun: true, lastResult: null }]);
    expect(proposal).toMatchObject({ totalTestCases: 3, neverRunCount: 1, notSelectedCount: 1, maxScore: 100 });
    const pointsOf = (row: Row) => Object.fromEntries(row.contributions.map(({ factor, points }) => [factor, points]));
    expect(pointsOf(proposal.selected[0])).toMatchObject({ requirementRisk: 22.4, failureHistory: 0, openDefects: 0, priority: 0 });
    expect(pointsOf(proposal.selected[1])).toMatchObject({ requirementRisk: 5.6, openDefects: 20, priority: 10 });

    const afterChange = await propose({ budget: 2, changedModuleIds: [modules[1].id], changedRequirementIds: [open.id] });
    expect(afterChange.maxScore).toBe(140);
    expect(pointsOf(afterChange.selected[0]).changeImpact).toBe(40);
    expect(pointsOf(afterChange.alternatives.concat(afterChange.selected).find((row: Row) => row.tcId === 'TC-003')).changeImpact).toBe(30);
    expect(await propose({ budget: 2 })).toMatchObject({ selected: proposal.selected.map(({ tcId }: Row) => ({ tcId })) });
  });

  test('stability_flakyRegressedAndAutomationHistory_isMeasuredHonestly', async () => {
    const projectId = await newProject('Stability');
    const [flaky, regressed, short, automated] = await newCases(projectId, 4);
    await seedHistory(projectId, flaky, 'PFPFP');
    await seedHistory(projectId, regressed, 'PPPFF');
    await seedHistory(projectId, short, 'PFP');
    const suite = await prisma.automationProject.create({ data: { name: 'Web', projectId } });
    const script = { code: 'x', source: 'TEMPLATE', automationProjectId: suite.id, createdAt: new Date(Date.now() - 10 * DAY) };
    await prisma.generatedScript.create({ data: { ...script, fileName: 'tc-004.spec.ts', testCaseId: automated } });
    const run = (index: number, status: string, file: string) => {
      const at = new Date(Date.now() - (5 - index) * DAY);
      return prisma.automationExecution.create({
        data: { runId: `RUN-00${index}`, status: 'FAILED', trigger: 'MANUAL', automationProjectId: suite.id, createdAt: at, endTime: at, results: [{ title: 't', file, status }] },
      });
    };
    await run(1, 'passed', 'generated/tc-004.spec.ts');
    await run(2, 'failed', 'generated/tc-004.spec.ts');
    await run(3, 'passed', 'repo/tc-004.spec.ts'); // same name in the repository: not this test case
    await prisma.automationExecution.create({ data: { runId: 'RUN-009', status: 'FAILED', trigger: 'MANUAL', automationProjectId: suite.id } });

    const res = await viewer.get(`projects/${projectId}/regression/stability`);

    expect(res.status()).toBe(200);
    const report = await res.json();
    expect(report).toMatchObject({ measured: 2, tooFewResults: 2, withoutResults: 0, automationResults: 2 });
    expect(report.flaky).toMatchObject([{ id: flaky, flakiness: { sample: 5, transitions: 4, rate: 1 } }]);
    expect(report.regressions.map(({ id }: { id: string }) => id).sort()).toEqual([regressed, automated].sort());
    const byAutomation = report.regressions.find(({ id }: { id: string }) => id === automated);
    expect(byAutomation.recent.map(({ label, source }: { label: string; source: string }) => [label, source])).toEqual([['RUN-001', 'AUTOMATION'], ['RUN-002', 'AUTOMATION']]);
  });

  test('compare_twoCycles_groupsEveryTestCase', async () => {
    const projectId = await newProject('Compare');
    const ids = await newCases(projectId, 7);
    const cycle = async (cycleId: string, results: Record<number, string>) =>
      (
        await prisma.testCycle.create({
          data: { cycleId, name: cycleId, projectId, executions: { create: Object.entries(results).map(([index, status]) => ({ testCaseId: ids[Number(index)], status })) } },
        })
      ).id;
    const base = await cycle('CYC-001', { 0: 'PASSED', 1: 'FAILED', 2: 'FAILED', 3: 'PASSED', 4: 'BLOCKED', 5: 'PASSED' });
    const target = await cycle('CYC-002', { 0: 'FAILED', 1: 'PASSED', 2: 'FAILED', 3: 'PASSED', 4: 'FAILED', 6: 'PENDING' });
    const compare = (query: string, api = viewer) => api.get(`projects/${projectId}/regression/compare?${query}`);

    const res = await compare(`base=${base}&target=${target}`);

    expect(res.status()).toBe(200);
    const { groups } = await res.json();
    const tcIds = Object.fromEntries(Object.entries(groups).map(([group, rows]) => [group, (rows as Array<{ tcId: string }>).map(({ tcId }) => tcId)]));
    expect(tcIds).toEqual({
      newlyFailing: ['TC-001'], fixed: ['TC-002'], stillFailing: ['TC-003'], stillPassing: ['TC-004'],
      notComparable: ['TC-005'], removed: ['TC-006'], added: ['TC-007'],
    });
    expect((await compare(`base=${base}&target=${base}`)).status()).toBe(400);
    expect((await compare(`base=${base}`)).status()).toBe(400);
    expect((await compare(`base=${base}&target=${foreign.cycleId}`)).status()).toBe(404);
  });

  test('regression_invalidInputOrForeignProject_isRejected', async () => {
    const projectId = await newProject('Regression access');
    const propose = (id: string, data: object) => admin.post(`projects/${id}/regression/selection`, { data });
    const foreignModule = await prisma.module.create({ data: { name: 'Foreign', projectId: foreign.projectId } });

    const invalid = await Promise.all([
      propose(projectId, {}),
      propose(projectId, { budget: 0 }),
      propose(projectId, { budget: 5, changedModuleIds: [foreignModule.id] }),
      propose(projectId, { budget: 5, changedRequirementIds: ['unknown'] }),
    ]);
    const foreignProject = await Promise.all([
      propose(foreign.projectId, { budget: 5 }),
      admin.get(`projects/${foreign.projectId}/regression/stability`),
      admin.get(`projects/${foreign.projectId}/regression/compare?base=a&target=b`),
    ]);

    expect(invalid.map((res) => res.status())).toEqual([400, 400, 400, 400]);
    expect(foreignProject.map((res) => res.status())).toEqual([404, 404, 404]);
    expect((await anon.get(`projects/${projectId}/regression/stability`)).status()).toBe(401);
    const empty = await (await propose(projectId, { budget: 5 })).json();
    expect(empty).toMatchObject({ selected: [], coverage: { highRisk: { percent: null }, requirements: { percent: null } } });
  });
});
