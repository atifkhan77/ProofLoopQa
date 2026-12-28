import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { prisma } from '@proofloop/prisma';

/**
 * WORK-10: runs whose job was lost (Redis wiped, worker crashed) must not stay unfinished forever.
 * The rows are seeded without a job; the worker's periodic reconciliation (every 30 s) finds them.
 */

const API = `${API_ORIGIN}/api/`;
const runId = Date.now();
const ORG = `E2E Recovery ${runId}`;

test.describe.configure({ mode: 'serial' });

let api: APIRequestContext;
let automationProjectId: string;

test.beforeAll(async () => {
  const anon = await request.newContext({ baseURL: API });
  const res = await anon.post('auth/register', {
    data: { email: `e2e-recovery-${runId}@example.com`, password: 'Passw0rd!', firstName: 'R', lastName: 'C', organizationName: ORG },
  });
  const { token } = await res.json();
  await anon.dispose();
  api = await request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
  const projectId = (await (await api.post('projects', { data: { name: 'Recovery' } })).json()).id;
  automationProjectId = (await (await api.post(`projects/${projectId}/automation`, { data: { name: 'Suite' } })).json()).id;
});

test.afterAll(async () => {
  await api?.dispose();
  await prisma.organization.deleteMany({ where: { name: ORG } });
  await prisma.$disconnect();
});

test('reconcile_lostRuns_failsRunningAndRequeuesPending', async () => {
  test.setTimeout(240_000); // one maintenance interval, plus a run that may be ahead in the queue
  const old = new Date(Date.now() - 10 * 60_000);
  const seed = (name: string, status: string) =>
    prisma.automationExecution.create({
      data: { runId: name, status, trigger: 'MANUAL', automationProjectId, startTime: status === 'RUNNING' ? old : null, createdAt: old, updatedAt: old },
    });
  const lost = await seed('RUN-001', 'RUNNING');
  const forgotten = await seed('RUN-002', 'PENDING');
  const read = async (id: string) => (await api.get(`automation/executions/${id}`)).json();

  await expect.poll(async () => (await read(lost.id)).status, { timeout: 60_000, intervals: [1_000] }).toBe('FAILED');
  // The requeued run is executed for real: this project has no scripts, which is its honest result.
  await expect.poll(async () => (await read(forgotten.id)).status, { timeout: 150_000, intervals: [1_000] }).toBe('FAILED');

  expect(await read(lost.id)).toMatchObject({ logs: expect.stringContaining('Run lost'), endTime: expect.any(String) });
  expect((await read(forgotten.id)).logs).toMatch(/Nothing to run|Docker is not available/);
});
