import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { prisma } from '@proofloop/prisma';
import { API_ORIGIN } from './helpers/env';
import { evidenceStore } from './helpers/evidence';

/** Module 9 end to end: a failing approved script in the Docker sandbox leaves real, downloadable evidence. */

const API = `${API_ORIGIN}/api/`;
const TOKEN_KEY = 'proofloop-auth-token';
const runId = Date.now();
const ORG = `E2E EvidenceWorker ${runId}`;
/** Fake credential: attached as text by the script, must be masked in the stored file. */
const SECRET = 'test-fake-secret-9021';
const RUN_TIMEOUT = 180_000;

const SCRIPT = `import { test, expect } from '@playwright/test';
test('shows the total', async ({ page }, testInfo) => {
  await testInfo.attach('request.txt', { body: 'token=' + process.env.API_TOKEN });
  await testInfo.attach('program.exe', { body: Buffer.from([0x4d, 0x5a, 0, 1, 2]) });
  await page.setContent('<h1>Total: 41</h1>');
  await expect(page.getByRole('heading')).toHaveText('Total: 42', { timeout: 1000 });
});
`;

const hasDocker = (() => {
  try {
    execFileSync('docker', ['version', '--format', '{{.Server.Version}}'], { stdio: 'ignore', timeout: 30_000 });
    return true;
  } catch {
    return false;
  }
})();

test.skip(!hasDocker, 'Docker is not available: automation runs execute in a Docker sandbox');

let api: APIRequestContext;
let token: string;
let executionId: string | undefined;

test.afterAll(async () => {
  await api?.dispose();
  await prisma.organization.deleteMany({ where: { name: ORG } });
  if (executionId) await evidenceStore.removeExecution(executionId);
  await prisma.$disconnect();
});

async function startFailingRun(): Promise<{ id: string; projectId: string }> {
  const anon = await request.newContext({ baseURL: API });
  const registered = await anon.post('auth/register', {
    data: { email: `e2e-evidence-worker-${runId}@example.com`, password: 'Passw0rd!', firstName: 'E', lastName: 'W', organizationName: ORG },
  });
  token = (await registered.json()).token;
  await anon.dispose();
  api = await request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
  const projectId = (await (await api.post('projects', { data: { name: 'Evidence worker' } })).json()).id;
  const suiteId = (await (await api.post(`projects/${projectId}/automation`, { data: { name: 'Failing suite' } })).json()).id;
  const environmentId = (await (await api.post(`projects/${projectId}/environments`, { data: { name: 'QA' } })).json()).id;
  expect((await api.post(`environments/${environmentId}/variables`, { data: { key: 'API_TOKEN', value: SECRET, isSecret: true } })).status()).toBe(201);
  const testCase = await prisma.testCase.create({
    data: { tcId: 'TC-001', title: 'Total', priority: 'HIGH', testType: 'UI', automationStatus: 'MANUAL', projectId },
  });
  const script = await (await api.post(`automation/${suiteId}/scripts/generate`, { data: { testCaseId: testCase.id } })).json();
  expect((await api.patch(`automation/scripts/${script.id}`, { data: { code: SCRIPT, status: 'APPROVED' } })).status()).toBe(200);
  const started = await api.post(`automation/${suiteId}/executions`, { data: { environmentId } });
  expect(started.status()).toBe(201);
  return { id: (await started.json()).id, projectId };
}

test('failingScript_inSandbox_leavesRealEvidence', async ({ page }) => {
  test.setTimeout(RUN_TIMEOUT + 90_000);
  const run = await startFailingRun();
  executionId = run.id;
  const evidence = async () => (await api.get(`automation/executions/${run.id}/evidence`)).json();
  await expect.poll(async () => (await evidence()).status, { timeout: RUN_TIMEOUT, intervals: [1_000] }).toMatch(/^(PASSED|FAILED)$/);

  const result = await evidence();
  expect(result, result.logs).toMatchObject({ status: 'FAILED', failedCount: 1, secretsInRun: true });
  type Artifact = { id: string; name: string; type: string; sizeBytes: number; sha256: string; testTitle: string };
  const artifacts: Artifact[] = result.artifacts;
  const download = async (artifact: Artifact) => (await api.get(`automation/executions/${run.id}/artifacts/${artifact.id}`)).body();
  const byType = (type: string) => artifacts.find((artifact) => artifact.type === type)!;

  // A real picture of the page in the container: PNG header, viewport size, recorded hash.
  const png = await download(byType('screenshot'));
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1280, 720]);
  expect(createHash('sha256').update(png).digest('hex')).toBe(byType('screenshot').sha256);
  expect(byType('screenshot').testTitle).toBe('shows the total');

  expect((await download(byType('trace'))).subarray(0, 4).toString('hex')).toBe('504b0304');
  expect((await download(byType('video'))).subarray(0, 4).toString('hex')).toBe('1a45dfa3');
  const note = artifacts.find((artifact) => artifact.name === 'request.txt')!;
  expect((await download(note)).toString()).toBe('token=***');
  expect(result.skippedArtifacts).toEqual([{ name: 'program.exe', reason: 'UNSUPPORTED_TYPE' }]);
  expect(JSON.stringify(result)).not.toContain(SECRET);

  await page.goto('/login');
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [TOKEN_KEY, token] as const);
  await page.goto(`/projects/${run.projectId}/evidence?run=${run.id}`);
  await page.getByRole('button', { name: 'View screenshot of shows the total' }).click();
  const image = page.getByRole('dialog').getByRole('img');
  await expect(image).toBeVisible();
  expect(await image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(1280);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'View video of shows the total' }).click();
  await expect.poll(() => page.getByRole('dialog').locator('video').evaluate((video: HTMLVideoElement) => video.readyState)).toBeGreaterThan(0);
});
