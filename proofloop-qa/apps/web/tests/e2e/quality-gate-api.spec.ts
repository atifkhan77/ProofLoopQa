import http from 'node:http';
import { API_ORIGIN, TARGET_PORT } from './helpers/env';
import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { prisma, type Role } from '@proofloop/prisma';

/** Release Quality Gate API: evidence rules, thresholds, saved evaluations, CI verdict, Slack. */

const API = `${API_ORIGIN}/api/`;
const runId = Date.now();
const ORG_PREFIX = `E2E QualityGate ${runId}`;
const WEBHOOK = `http://127.0.0.1:${TARGET_PORT}`;

// Not serial: every test seeds its own project.

let anon: APIRequestContext;
let admin: APIRequestContext;
let engineer: APIRequestContext;
let viewer: APIRequestContext;
let other: APIRequestContext;
let orgId: string;
let slack: http.Server;
const slackMessages: string[] = [];

async function register(tag: string) {
  const res = await anon.post('auth/register', {
    data: { email: `e2e-gate-${tag}-${runId}@example.com`, password: 'Passw0rd!', firstName: 'E2E', lastName: tag, organizationName: `${ORG_PREFIX} ${tag}` },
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

/** Each test works in its own project, so results do not depend on other tests. */
async function seedProject(name: string): Promise<string> {
  const res = await admin.post('projects', { data: { name } });
  expect(res.status()).toBe(201);
  return (await res.json()).id;
}

async function seedRequirement(projectId: string, reqId = 'REQ-1'): Promise<string> {
  const area = await prisma.module.upsert({
    where: { projectId_name: { projectId, name: 'Payments' } },
    create: { projectId, name: 'Payments' },
    update: {},
  });
  const requirement = await prisma.requirement.create({
    data: { reqId, title: reqId, description: 'd', priority: 'HIGH', businessCriticality: 'HIGH', moduleId: area.id, projectId },
  });
  return requirement.id;
}

/** A test case with one execution per result, oldest first; result n belongs to cycle CYC-n. */
async function seedTestCase(projectId: string, tcId: string, results: string[], requirementId?: string): Promise<string> {
  const testCase = await prisma.testCase.create({
    data: { tcId, title: tcId, priority: 'HIGH', testType: 'UI', automationStatus: 'MANUAL', projectId, requirementId },
  });
  for (const [index, status] of results.entries()) {
    const cycleId = `CYC-${index + 1}`;
    const cycle = await prisma.testCycle.upsert({
      where: { projectId_cycleId: { projectId, cycleId } },
      create: { projectId, cycleId, name: `Cycle ${index + 1}` },
      update: {},
    });
    await prisma.testExecution.create({
      data: { status, testCycleId: cycle.id, testCaseId: testCase.id, executedAt: new Date(Date.UTC(2026, 0, index + 1)) },
    });
  }
  return testCase.id;
}

const seedRisk = (requirementId: string, data: object = {}) =>
  prisma.risk.create({ data: { title: 'Outage', description: 'd', probability: 5, impact: 5, riskScore: 25, level: 'CRITICAL', requirementId, ...data } });

const seedSlack = (projectId: string, path: string) =>
  prisma.integration.create({ data: { type: 'SLACK', projectId, webhookUrl: `${WEBHOOK}${path}` } });

const gate = (projectId: string, path: string) => `projects/${projectId}/quality-gate/${path}`;
const configure = async (projectId: string, data: object) => {
  const res = await admin.put(gate(projectId, 'config'), { data });
  expect(res.status()).toBe(200);
  return res.json();
};
const evaluate = async (projectId: string) => {
  const res = await viewer.get(gate(projectId, 'evaluate'));
  expect(res.status()).toBe(200);
  return res.json();
};
const save = async (projectId: string, data: object = {}) => {
  const res = await engineer.post(gate(projectId, 'evaluations'), { data });
  expect(res.status()).toBe(201);
  return res.json();
};

test.beforeAll(async () => {
  slack = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      slackMessages.push(body);
      res.writeHead(req.url === '/gone' ? 410 : 200).end();
    });
  });
  await new Promise<void>((resolve) => slack.listen(TARGET_PORT, '127.0.0.1', resolve));

  anon = await request.newContext({ baseURL: API });
  const a = await register('admin');
  orgId = a.organizationId;
  admin = await client(a.token);
  engineer = await member('QA_ENGINEER');
  viewer = await member('VIEWER');
  other = await client((await register('other')).token);
});

test.afterAll(async () => {
  await Promise.all([anon, admin, engineer, viewer, other].map((context) => context?.dispose()));
  await new Promise((resolve) => slack.close(resolve));
  // Defect.reporter is Restrict: defects go before their organization (DEF-02).
  await prisma.defect.deleteMany({ where: { project: { organization: { name: { startsWith: ORG_PREFIX } } } } });
  await prisma.organization.deleteMany({ where: { name: { startsWith: ORG_PREFIX } } });
  await prisma.$disconnect();
});

test('evaluate_emptyProject_isGoWithNullRatesAndNoEvidenceWarning', async () => {
  const projectId = await seedProject('Empty');

  const result = await evaluate(projectId);

  expect(result).toMatchObject({ status: 'GO', isReleaseReady: true, hasEvidence: false });
  expect(result.metrics).toMatchObject({ overallPassRate: null, requirementCoverageRate: null });
  expect(result.warnings.join(' ')).toMatch(/no evidence/i);
});

test('evaluate_enforcedThresholdsWithoutData_block', async () => {
  const projectId = await seedProject('Enforced without data');
  await configure(projectId, { minPassRate: 1, minRequirementCoverage: 1 });

  const result = await evaluate(projectId);

  expect(result.status).toBe('NO_GO');
  expect(result.metrics.failedCriteria).toEqual(['passRate', 'requirementCoverage']);
  expect(result.blockingReasons).toHaveLength(2);
});

test('evaluate_passRate_usesLatestResultPerTestCaseAndNamesCycles', async () => {
  const projectId = await seedProject('Pass rate');
  await seedTestCase(projectId, 'TC-FIXED', ['FAILED', 'FAILED', 'PASSED']);
  await seedTestCase(projectId, 'TC-BROKEN', ['PASSED', 'FAILED', 'PENDING']);
  await seedTestCase(projectId, 'TC-NEW', []);
  await configure(projectId, { minPassRate: 50 });

  const atThreshold = await evaluate(projectId);
  await configure(projectId, { minPassRate: 51 });
  const above = await evaluate(projectId);

  expect(atThreshold.metrics).toMatchObject({ overallPassRate: 50, executedTestCases: 2, passedTestCases: 1, totalTestCases: 3 });
  expect(atThreshold.metrics.cycles.map((cycle: { cycleId: string }) => cycle.cycleId)).toEqual(['CYC-3', 'CYC-2']);
  expect(atThreshold.criteria.passRate.passed).toBe(true);
  expect(above.criteria.passRate).toMatchObject({ passed: false, required: true, minimum: 51 });
});

test('evaluate_requirementCoverage_excludesRequirementsWithActiveCriticalDefect', async () => {
  const projectId = await seedProject('Coverage');
  await seedTestCase(projectId, 'TC-1', ['PASSED'], await seedRequirement(projectId, 'REQ-1'));
  const buggy = await seedTestCase(projectId, 'TC-2', ['PASSED'], await seedRequirement(projectId, 'REQ-2'));
  await seedRequirement(projectId, 'REQ-3');
  const created = await admin.post(`projects/${projectId}/defects`, { data: { title: 'Crash', description: 'd', severity: 'CRITICAL', testCaseId: buggy } });
  expect(created.status()).toBe(201);

  const result = await evaluate(projectId);

  expect(result.metrics).toMatchObject({ totalRequirements: 3, coveredRequirements: 1, requirementCoverageRate: 33, activeCriticalDefects: 1 });
});

test('evaluate_openCriticalRisk_needsPassingLatestResult', async () => {
  const cases: Array<[string, string[], boolean]> = [
    ['never run', [], false],
    ['failing', ['PASSED', 'FAILED'], false],
    ['fixed', ['FAILED', 'PASSED'], true],
    ['skipped after pass', ['PASSED', 'SKIPPED'], true],
  ];

  for (const [name, results, passed] of cases) {
    const projectId = await seedProject(`Risk ${name}`);
    const requirementId = await seedRequirement(projectId);
    await seedRisk(requirementId);
    await seedTestCase(projectId, 'TC-1', results, requirementId);

    const { criteria } = await evaluate(projectId);

    expect(criteria.criticalRisks.passed, name).toBe(passed);
  }
});

test('evaluate_untestedRiskByStatus_blocksOnlyWithoutEffectiveDecision', async () => {
  const cases: Array<[object, boolean]> = [
    [{ status: 'OPEN' }, false],
    [{ status: 'CLOSED' }, true],
    [{ status: 'ACCEPTED' }, true],
    [{ status: 'MITIGATED', residualProbability: 1, residualImpact: 5 }, true],
    [{ status: 'MITIGATED', residualProbability: 3, residualImpact: 4 }, false],
    [{ status: 'MITIGATED', residualProbability: 4, residualImpact: 5 }, false],
  ];

  for (const [risk, passed] of cases) {
    const projectId = await seedProject(`Risk ${JSON.stringify(risk)}`);
    await seedRisk(await seedRequirement(projectId), risk);

    const { criteria } = await evaluate(projectId);

    expect(criteria.criticalRisks.passed, JSON.stringify(risk)).toBe(passed);
  }
});

test('updateConfig_validAndInvalidValues_storesAuditsAndRejects', async () => {
  const projectId = await seedProject('Config');
  await configure(projectId, { minPassRate: 90, minRequirementCoverage: 80 });

  // A client that does not know the new thresholds must not switch them off.
  const updated = await configure(projectId, { maxActiveHighDefects: 1 });
  await configure(projectId, { maxActiveHighDefects: 1 });

  expect(updated).toMatchObject({ minPassRate: 90, minRequirementCoverage: 80, maxActiveHighDefects: 1 });
  for (const data of [{ minPassRate: 101 }, { minRequirementCoverage: -1 }, { minPassRate: 1.5 }, { maxActiveHighDefects: 3_000_000_000 }]) {
    expect((await admin.put(gate(projectId, 'config'), { data })).status(), JSON.stringify(data)).toBe(400);
  }
  const audit = await prisma.auditLog.findMany({ where: { projectId, action: 'quality_gate.config_updated' }, orderBy: { createdAt: 'asc' } });
  expect(audit).toHaveLength(2); // the repeated save changed nothing
  expect(audit[1].details).toEqual({ changes: { maxActiveHighDefects: { from: 2, to: 1 } } });
});

test('saveEvaluation_afterChange_keepsHistoryAndComparesWithPrevious', async () => {
  const projectId = await seedProject('History');
  const testCaseId = await seedTestCase(projectId, 'TC-1', ['PASSED']);
  const first = await save(projectId, { releaseName: ' 1.0.0 ' });
  await prisma.testExecution.updateMany({ where: { testCaseId }, data: { status: 'FAILED' } });
  await configure(projectId, { minPassRate: 80 });

  const second = await save(projectId, { releaseName: '1.1.0' });

  expect(first).toMatchObject({ status: 'GO', releaseName: '1.0.0', comparison: null });
  expect(second).toMatchObject({ status: 'NO_GO', config: { minPassRate: 80 }, metrics: { overallPassRate: 0 } });
  expect(second.comparison).toMatchObject({
    previous: { id: first.id, status: 'GO', releaseName: '1.0.0' },
    statusChanged: true,
    newlyFailing: ['passRate'],
    resolved: [],
  });
  expect(second.comparison.metrics).toContainEqual({ metric: 'overallPassRate', from: 100, to: 0 });
  expect(second.comparison.config).toContainEqual({ field: 'minPassRate', from: 0, to: 80 });

  const page = await viewer.get(gate(projectId, 'evaluations?limit=1&offset=1'));
  expect(page.headers()['x-total-count']).toBe('2');
  expect((await page.json()).map((item: { id: string }) => item.id)).toEqual([first.id]);
  const detail = await (await viewer.get(gate(projectId, `evaluations/${second.id}`))).json();
  expect(detail).toEqual(second);
  expect(await prisma.auditLog.count({ where: { entityId: second.id, action: 'quality_gate.evaluated' } })).toBe(1);
});

test('evaluate_withoutSaving_leavesNoRecord', async () => {
  const projectId = await seedProject('Unsaved');

  await evaluate(projectId);

  expect(await prisma.qualityGateEvaluation.count({ where: { projectId } })).toBe(0);
});

test('saveEvaluation_invalidInput_returns400', async () => {
  const projectId = await seedProject('Invalid input');

  for (const data of [{ releaseName: ' ' }, { releaseName: 'x'.repeat(101) }, { notify: 'yes' }]) {
    expect((await engineer.post(gate(projectId, 'evaluations'), { data })).status(), JSON.stringify(data)).toBe(400);
  }
  expect((await viewer.get(gate(projectId, 'evaluations?limit=0'))).status()).toBe(400);
});

test('verdict_withApiToken_returns200AndCompactBodyForBothOutcomes', async () => {
  const projectId = await seedProject('CI');
  const created = await engineer.post('organization/api-tokens', { data: { name: 'ci', role: 'VIEWER', expiresInDays: 30 } });
  expect(created.status()).toBe(201);
  const ci = await client((await created.json()).token);

  const go = await ci.get(gate(projectId, 'verdict'));
  await configure(projectId, { minPassRate: 90 });
  const noGo = await ci.get(gate(projectId, 'verdict'));
  const [goBody, body] = [await go.json(), await noGo.json()];
  await ci.dispose(); // also discards the bodies of its responses

  expect([go.status(), noGo.status()]).toEqual([200, 200]);
  expect(goBody).toMatchObject({ status: 'GO', blockingReasons: [] });
  expect(Object.keys(body).sort()).toEqual(['blockingReasons', 'evaluatedAt', 'hasEvidence', 'projectId', 'status', 'warnings']);
  expect(body.status).toBe('NO_GO');
  expect(body.blockingReasons).toHaveLength(1);
});

test('notify_delivered_reportsSentAndEscapesUserText', async () => {
  const projectId = await seedProject('Shop <!channel> & more');
  await seedSlack(projectId, '/ok');
  slackMessages.length = 0;

  const saved = await save(projectId, { releaseName: '<!here>', notify: true });

  expect(saved.notification).toEqual({ sent: true, error: null });
  expect(slackMessages).toHaveLength(1);
  const { text, blocks } = JSON.parse(slackMessages[0]);
  expect(text).toContain('Shop &lt;!channel&gt; &amp; more');
  expect(JSON.stringify(blocks)).toContain('&lt;!here&gt;');
  expect(slackMessages[0]).not.toMatch(/<!(channel|here)>/);
});

test('notify_slackRejectsOrMissing_evaluationSucceedsAndReportsError', async () => {
  const broken = await seedProject('Broken Slack');
  await seedSlack(broken, '/gone');
  const missing = await seedProject('No Slack');

  const saved = await save(broken, { notify: true });
  const evaluated = await engineer.get(gate(missing, 'evaluate?notify=true'));

  expect(saved).toMatchObject({ status: 'GO', notification: { sent: false } });
  expect(saved.notification.error).toMatch(/slack/i);
  expect(evaluated.status()).toBe(200);
  expect((await evaluated.json()).notification).toMatchObject({ sent: false, error: expect.stringMatching(/not configured/i) });
});

test('gateEndpoints_viewerEngineerOtherOrgAndAnonymous_getExactStatus', async () => {
  const projectId = await seedProject('Access');
  const { id } = await save(projectId);
  const reads = ['evaluate', 'verdict', 'config', 'evaluations', `evaluations/${id}`].map((path) => gate(projectId, path));

  for (const path of reads) {
    expect((await viewer.get(path)).status(), path).toBe(200);
    expect((await other.get(path)).status(), path).toBe(404);
    expect((await anon.get(path)).status(), path).toBe(401);
  }
  expect((await viewer.post(gate(projectId, 'evaluations'), { data: {} })).status()).toBe(403);
  expect((await other.post(gate(projectId, 'evaluations'), { data: {} })).status()).toBe(404);
  expect((await engineer.put(gate(projectId, 'config'), { data: {} })).status()).toBe(403);
  expect((await other.put(gate(projectId, 'config'), { data: {} })).status()).toBe(404);
  // The evaluation must be looked up inside the project of the URL.
  const second = await seedProject('Access 2');
  expect((await viewer.get(gate(second, `evaluations/${id}`))).status()).toBe(404);
  expect(await prisma.qualityGateEvaluation.count({ where: { projectId } })).toBe(1);
});
