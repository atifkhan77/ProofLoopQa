import type http from 'node:http';
import { test, expect, type APIRequestContext } from '@playwright/test';
import { prisma } from '@proofloop/prisma';
import { closeServer, create, createApiWorkspace, type ApiWorkspace } from './helpers/api-workspace';
import { startTarget, TARGET } from './helpers/target-server';

/** Collection runs: order, stop on failure, limits, rate budget, history, SSRF. */
test.describe.configure({ mode: 'serial' });

const RATE_LIMIT = 200; // API_EXECUTION_RATE_LIMIT in playwright.config.ts
let ws: ApiWorkspace;
let target: http.Server;

interface Execution {
  status: string;
  statusCode: number;
  errorMessage: string | null;
  request: { name: string };
}
interface Run {
  id: string;
  status: string;
  passedCount: number;
  failedCount: number;
  finishedAt: string | null;
  executions: Execution[];
}

const passing = { method: 'GET', endpoint: `${TARGET}/json`, assertions: [{ type: 'status', operator: 'equals', value: 200 }] };
const failing = { method: 'GET', endpoint: `${TARGET}/json`, assertions: [{ type: 'status', operator: 'equals', value: 500 }] };

async function collectionWith(as: APIRequestContext, projectId: string, name: string, requests: object[]): Promise<string> {
  const collection = await create(as, `projects/${projectId}/api-collections`, { name });
  for (const [i, data] of requests.entries()) await create(as, `api-collections/${collection.id}/requests`, { name: `R${i + 1}`, ...data });
  return collection.id;
}

async function runToEnd(as: APIRequestContext, collectionId: string, data: object = {}): Promise<Run> {
  const started = await as.post(`api-collections/${collectionId}/runs`, { data });
  expect(started.status(), await started.text()).toBe(202);
  const { id } = await started.json();
  let run: Run | undefined;
  await expect
    .poll(async () => {
      run = (await (await as.get(`api-collection-runs/${id}`)).json()) as Run;
      return run.status;
    }, { timeout: 30_000 })
    .not.toBe('RUNNING');
  return run!;
}

test.beforeAll(async () => {
  target = await startTarget();
  ws = await createApiWorkspace('api-runs');
});

test.afterAll(async () => {
  await closeServer(target);
  await ws?.dispose();
});

test('run_executesAllRequestsInOrder_andRecordsEachResult', async () => {
  const id = await collectionWith(ws.admin, ws.projectId, 'Mixed', [passing, failing, { method: 'GET', endpoint: '{{baseUrl}}/json' }]);
  const environment = await create(ws.admin, `projects/${ws.projectId}/environments`, { name: 'QA', baseUrl: TARGET });

  const run = await runToEnd(ws.engineer, id, { environmentId: environment.id });

  expect(run).toMatchObject({ status: 'FAILED', passedCount: 2, failedCount: 1, environment: { name: 'QA' }, triggeredBy: { firstName: 'Api' } });
  expect(run.finishedAt).not.toBeNull();
  expect(run.executions.map((e) => [e.request.name, e.status])).toEqual([['R1', 'PASSED'], ['R2', 'FAILED'], ['R3', 'PASSED']]);
  expect(await prisma.apiExecution.count({ where: { collectionRunId: run.id, environmentId: environment.id } })).toBe(3);
});

test('stopOnFailure_leavesTheRemainingRequestsUnsent', async () => {
  const id = await collectionWith(ws.admin, ws.projectId, 'Stop', [passing, failing, passing]);
  const run = await runToEnd(ws.admin, id, { stopOnFailure: true });
  expect(run.executions.map((e) => e.request.name)).toEqual(['R1', 'R2']);
  expect(run).toMatchObject({ status: 'FAILED', passedCount: 1, failedCount: 1 });
});

test('blockedAndUnresolvableRequests_areFailedSteps_notAnAbortedRun', async () => {
  const id = await collectionWith(ws.admin, ws.projectId, 'Blocked', [
    { method: 'GET', endpoint: 'http://169.254.169.254/latest/meta-data/' },
    { method: 'GET', endpoint: `${TARGET}/redirect-ip` },
    { method: 'GET', endpoint: `${TARGET}/{{MISSING}}` },
    passing,
  ]);

  const { executions } = await runToEnd(ws.admin, id);

  expect(executions.map((e) => e.status)).toEqual(['FAILED', 'FAILED', 'FAILED', 'PASSED']);
  expect(executions[0]).toMatchObject({ statusCode: 0, errorMessage: expect.stringMatching(/^SSRF Blocked/) });
  expect(executions[1].errorMessage).toMatch(/^SSRF Blocked/);
  expect(executions[2].errorMessage).toContain('Unresolved variables: {{MISSING}}');
});

test('startRun_emptyTooLargeOrForeignEnvironment_isRejectedWithoutARun', async () => {
  const empty = await collectionWith(ws.admin, ws.projectId, 'Empty', []);
  const large = await collectionWith(ws.admin, ws.projectId, 'Large', []);
  await prisma.apiRequest.createMany({
    data: Array.from({ length: 51 }, (_, i) => ({ name: `L${i}`, method: 'GET', endpoint: `${TARGET}/json`, sequenceNumber: i + 1, collectionId: large })),
  });
  const start = (id: string, data: object = {}) => ws.admin.post(`api-collections/${id}/runs`, { data });

  const tooLarge = await start(large);

  expect(tooLarge.status()).toBe(400);
  expect((await tooLarge.json()).error).toContain('limited to 50 requests');
  expect((await start(empty)).status()).toBe(400);
  expect((await start(large, { stopOnFailure: 'yes' })).status()).toBe(400);
  const one = await collectionWith(ws.admin, ws.projectId, 'One', [passing]);
  expect((await start(one, { environmentId: '00000000-0000-0000-0000-000000000000' })).status()).toBe(400);
  expect(await prisma.apiCollectionRun.count({ where: { collectionId: { in: [empty, large, one] } } })).toBe(0);
});

test('runHistory_isPagedNewestFirst_andViewersSeeNoResponseDetails', async () => {
  const id = await collectionWith(ws.admin, ws.projectId, 'History', [
    { ...passing, assertions: [{ type: 'body', path: '$.user.name', operator: 'equals', value: 'Bob' }] },
  ]);
  const first = await runToEnd(ws.admin, id);
  const second = await runToEnd(ws.admin, id);

  const page = await ws.viewer.get(`api-collections/${id}/runs?limit=1`);
  const detail = await ws.viewer.get(`api-collection-runs/${first.id}`);

  expect(page.headers()['x-total-count']).toBe('2');
  expect((await page.json()).map((r: Run) => r.id)).toEqual([second.id]);
  expect(detail.status()).toBe(200);
  expect(await detail.text()).not.toContain('Ada');
});

test('runEndpoints_viewerCannotStart_otherOrgGets404', async () => {
  const id = await collectionWith(ws.admin, ws.projectId, 'Private', [passing]);
  const run = await runToEnd(ws.admin, id);

  expect((await ws.viewer.post(`api-collections/${id}/runs`)).status()).toBe(403);
  expect((await ws.other.post(`api-collections/${id}/runs`)).status()).toBe(404);
  expect((await ws.other.get(`api-collections/${id}/runs`)).status()).toBe(404);
  expect((await ws.other.get(`api-collection-runs/${run.id}`)).status()).toBe(404);
  expect((await ws.anon.get(`api-collection-runs/${run.id}`)).status()).toBe(401);
});

test('abandonedRun_isClosedAsFailed_whenTheHistoryIsRead', async () => {
  const id = await collectionWith(ws.admin, ws.projectId, 'Abandoned', [passing]);
  const stale = await prisma.apiCollectionRun.create({ data: { status: 'RUNNING', collectionId: id, startedAt: new Date(Date.now() - 60 * 60_000) } });
  const active = await prisma.apiCollectionRun.create({ data: { status: 'RUNNING', collectionId: id } });

  const runs: Run[] = await (await ws.admin.get(`api-collections/${id}/runs`)).json();

  expect(runs.map((r) => [r.id, r.status])).toEqual([[active.id, 'RUNNING'], [stale.id, 'FAILED']]);
});

test('everyRequestOfARun_countsAgainstTheOrganizationsRateLimit', async () => {
  test.setTimeout(120_000);
  // Arrange: a fresh organization with 3 executions left in the current window.
  const limited = await ws.registerOrg('limit');
  const project = await create(limited, 'projects', { name: 'L' });
  const id = await collectionWith(limited, project.id, 'L', Array(5).fill(passing));
  const invalid = await create(limited, `api-collections/${await collectionWith(limited, project.id, 'Burn', [])}/requests`, { name: 'x', method: 'GET', endpoint: '/x' });
  for (let sent = 0; sent < RATE_LIMIT - 3; sent += 20) {
    await Promise.all(Array.from({ length: Math.min(20, RATE_LIMIT - 3 - sent) }, () => limited.post(`api-requests/${invalid.id}/execute`)));
  }

  // Act
  const run = await runToEnd(limited, id);
  const next = await limited.post(`api-collections/${id}/runs`);

  // Assert: 3 sent, the 4th is refused and ends the run.
  expect(run.executions.map((e) => e.status)).toEqual(['PASSED', 'PASSED', 'PASSED', 'FAILED']);
  expect(run.executions[3]).toMatchObject({ statusCode: 0, errorMessage: expect.stringContaining('rate limit was reached') });
  expect(next.status()).toBe(429);
});
