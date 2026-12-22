import { API_ORIGIN } from './helpers/env';
import { execFileSync, execSync } from 'node:child_process';
import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { prisma } from '@proofloop/prisma';

/**
 * Module 5 worker regression: the API enqueues a BullMQ job, apps/worker (started by
 * playwright.config.ts) runs the APPROVED script in the Docker sandbox and stores its real
 * results. Skipped only where Docker is absent.
 */

const API = `${API_ORIGIN}/api/`;
const TOKEN_KEY = 'proofloop-auth-token';
const runId = Date.now();
const ORG = `E2E Worker ${runId}`;
const SUITE = 'Worker Suite';

/** Fake credential: the script prints it, the stored log must not contain it. */
const SECRET = 'test-fake-secret-4711';
/** npm install and browser start inside the container; another run may be ahead in the queue. */
const RUN_TIMEOUT = 180_000;

const SCRIPT = `import { test, expect } from '@playwright/test';
test('approved script runs in a browser', async ({ page }) => {
  console.log('token:', process.env.API_TOKEN);
  await page.setContent('<h1>Sandbox</h1>');
  await expect(page.getByRole('heading')).toHaveText('Sandbox');
});
test('skipped on purpose', async () => { test.skip(true, 'not relevant'); });
`;
/** Runs until it is stopped. */
const ENDLESS_SCRIPT = `import { test } from '@playwright/test';
test.setTimeout(0);
test('never ends', async () => { console.log('endless test started'); await new Promise(() => setInterval(() => {}, 1000)); });
`;

const hasDocker = (() => {
  try {
    execFileSync('docker', ['version', '--format', '{{.Server.Version}}'], { stdio: 'ignore', timeout: 30_000 });
    return true;
  } catch {
    return false;
  }
})();

test.describe.configure({ mode: 'serial' });
test.skip(!hasDocker, 'Docker is not available: automation runs execute in a Docker sandbox');

let api: APIRequestContext;
let token: string;
let projectId: string;
let automationProjectId: string;
let environmentId: string;
let scriptId: string;

test.beforeAll(async () => {
  const anon = await request.newContext({ baseURL: API });
  token = (
    await (
      await anon.post('auth/register', {
        data: { email: `e2e-worker-${runId}@example.com`, password: 'Passw0rd!', firstName: 'W', lastName: 'K', organizationName: ORG },
      })
    ).json()
  ).token;
  await anon.dispose();
  api = await request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
  projectId = (await (await api.post('projects', { data: { name: `Worker Project ${runId}` } })).json()).id;
  automationProjectId = (await (await api.post(`projects/${projectId}/automation`, { data: { name: SUITE } })).json()).id;
  environmentId = (await (await api.post(`projects/${projectId}/environments`, { data: { name: 'QA' } })).json()).id;
  const variable = await api.post(`environments/${environmentId}/variables`, { data: { key: 'API_TOKEN', value: SECRET, isSecret: true } });
  expect(variable.status()).toBe(201);

  // Generated from a test case, then edited and approved through the API like a reviewer would.
  const testCase = await prisma.testCase.create({
    data: { tcId: 'TC-001', title: 'Sandbox smoke', priority: 'HIGH', testType: 'UI', automationStatus: 'MANUAL', projectId },
  });
  const generated = await api.post(`automation/${automationProjectId}/scripts/generate`, { data: { testCaseId: testCase.id } });
  expect(generated.status()).toBe(201);
  scriptId = (await generated.json()).id;
  expect((await api.patch(`automation/scripts/${scriptId}`, { data: { code: SCRIPT, status: 'APPROVED' } })).status()).toBe(200);
});

test.afterAll(async () => {
  await api?.dispose();
  await prisma.organization.deleteMany({ where: { name: ORG } });
  await prisma.$disconnect();
});

type Run = {
  id: string;
  runId: string;
  status: string;
  startTime: string | null;
  endTime: string | null;
  passedCount: number;
  failedCount: number;
  skippedCount: number;
  logUrl: string | null;
  projectEnvironment: { name: string } | null;
};

const listRuns = async (): Promise<Run[]> => (await api.get(`automation/${automationProjectId}/executions`)).json();

const containersOf = (executionId: string) =>
  execFileSync('docker', ['ps', '-aq', '--filter', `label=proofloop.execution=${executionId}`], { encoding: 'utf8' }).trim();

test('triggered run goes PENDING -> RUNNING -> PASSED with the results of the approved script', async () => {
  test.setTimeout(RUN_TIMEOUT + 60_000);

  const res = await api.post(`automation/${automationProjectId}/executions`, { data: { environmentId } });
  expect(res.status()).toBe(201);
  const created = await res.json();
  expect(created.status).toBe('PENDING');

  // Starting the container takes seconds, so RUNNING is observable.
  await expect.poll(async () => (await listRuns())[0].status, { timeout: 60_000 }).toBe('RUNNING');
  const running = (await listRuns())[0];
  expect(running.startTime).not.toBeNull();
  expect(running.endTime).toBeNull();

  await expect
    .poll(async () => (await listRuns())[0].status, { timeout: RUN_TIMEOUT, intervals: [1_000] })
    .toMatch(/^(PASSED|FAILED)$/);

  const run = await (await api.get(`automation/executions/${created.id}`)).json();
  expect(run.status, run.logs).toBe('PASSED');
  expect(run.runId).toBe('RUN-001');
  expect(run.projectEnvironment?.name).toBe('QA');
  expect(run.logUrl).toBeNull(); // no fabricated log links
  expect(run.artifacts).toBeNull();
  expect(Date.parse(run.endTime)).toBeGreaterThan(Date.parse(run.startTime));
  expect([run.passedCount, run.failedCount, run.skippedCount]).toEqual([1, 0, 1]);
  expect(run.results.map((r: { title: string; status: string }) => [r.title, r.status])).toEqual([
    ['approved script runs in a browser', 'passed'],
    ['skipped on purpose', 'skipped'],
  ]);
  expect(run.logs).toContain('token: ***'); // the decrypted value reached the test, and was masked
  expect(JSON.stringify(run)).not.toContain(SECRET);
  expect(containersOf(created.id)).toBe('');
});

test('UI: run history updates by itself; Stop ends a running test and removes its container', async ({ page }) => {
  test.setTimeout(RUN_TIMEOUT + 60_000);
  expect((await api.patch(`automation/scripts/${scriptId}`, { data: { code: ENDLESS_SCRIPT, status: 'APPROVED' } })).status()).toBe(200);
  const run = await (await api.post(`automation/${automationProjectId}/executions`, { data: {} })).json();

  await page.goto('/login');
  await page.evaluate(([k, t]) => localStorage.setItem(k, t), [TOKEN_KEY, token] as const);
  await page.goto(`/projects/${projectId}/automation`);
  const card = page.getByRole('article', { name: SUITE });
  await card.getByRole('button', { name: 'View History' }).click();
  const rows = card.getByRole('list', { name: `Run history for ${SUITE}` }).getByRole('listitem');
  await expect(rows.first()).toContainText('RUN-002');
  await expect(rows.last()).toContainText(/1 passed · 0 failed · 1 skipped · \d+s/);
  await expect(rows.first()).toContainText('RUNNING', { timeout: 60_000 }); // no Refresh click
  await expect.poll(() => containersOf(run.id), { timeout: 60_000 }).not.toBe('');

  await rows.first().getByRole('button', { name: 'Stop RUN-002' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Stop run' }).click();
  await expect(rows.first()).toContainText('CANCELLED');

  await expect.poll(() => containersOf(run.id), { timeout: 30_000 }).toBe('');
  // The log is written after the container is gone: the worker is done with the run, status untouched.
  await expect.poll(async () => (await (await api.get(`automation/executions/${run.id}`)).json()).logs, { timeout: 30_000 }).toContain('[runner]');
  expect((await listRuns())[0].status).toBe('CANCELLED');
});

// Opt-in: stops the proofloop-redis container. Run with:
//   $env:E2E_REDIS_OUTAGE='1'; npm run test:e2e -w @proofloop/web -- automation-worker
test('Redis down: trigger returns 503 fast, run is CANCELLED (not stuck PENDING), API stays up', async () => {
  test.skip(process.env.E2E_REDIS_OUTAGE !== '1', 'opt-in: set E2E_REDIS_OUTAGE=1');
  test.setTimeout(120_000);
  execSync('docker stop proofloop-redis', { stdio: 'ignore' });
  try {
    const started = Date.now();
    const res = await api.post(`automation/${automationProjectId}/executions`, { data: {} });
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(res.status()).toBe(503);
    expect(await res.json()).toEqual({ error: 'Execution queue is unavailable, please retry' });

    const runs = await listRuns(); // API still serving
    expect(runs[0].runId).toBe('RUN-003');
    expect(runs[0].status).toBe('CANCELLED');
  } finally {
    execSync('docker start proofloop-redis', { stdio: 'ignore' });
  }
  // After Redis is back, triggering works again. Attempts made while the API's Redis connection
  // is still reconnecting are 503 + CANCELLED too, so the exact run number is not fixed.
  let createdRunId = '';
  await expect
    .poll(
      async () => {
        const r = await api.post(`automation/${automationProjectId}/executions`, { data: {} });
        if (r.status() === 201) createdRunId = (await r.json()).runId;
        return r.status();
      },
      { timeout: 60_000, intervals: [2_000] },
    )
    .toBe(201);

  const runs = (await listRuns()).reverse(); // oldest first
  expect(runs.map((r) => r.runId)).toEqual(runs.map((_, i) => `RUN-${String(i + 1).padStart(3, '0')}`)); // no gaps
  expect(runs.at(-1)!.runId).toBe(createdRunId);
  expect(runs.at(-1)!.status).not.toBe('CANCELLED');
  // Every run between the outage trigger and the successful one was cancelled, not left PENDING.
  for (const r of runs.slice(2, -1)) expect(r.status).toBe('CANCELLED');
});
