import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { test, expect, request, type APIRequestContext } from '@playwright/test';
import type { StoredArtifact } from '@proofloop/evidence-engine';
import { prisma, type Role } from '@proofloop/prisma';
import { API_ORIGIN } from './helpers/env';
import { evidenceStore, PNG, seedRun, TRACE } from './helpers/evidence';

/** Module 9 Evidence Explorer backend: list filters and paging, download headers, roles, tenancy, integrity. */

const API = `${API_ORIGIN}/api/`;
const runId = Date.now();
const ORG_PREFIX = `E2E Evidence ${runId}`;

test.describe.configure({ mode: 'serial' });

let anon: APIRequestContext;
let admin: APIRequestContext;
let viewer: APIRequestContext;
let other: APIRequestContext;
let orgId: string;
let projectId: string;
let suiteId: string;
let environmentId: string;
let run: { id: string };
let emptyRun: { id: string };
let screenshot: StoredArtifact;
let trace: StoredArtifact;
let text: StoredArtifact;
const executionIds: string[] = [];

async function register(tag: string) {
  const res = await anon.post('auth/register', {
    data: { email: `e2e-evidence-${tag}-${runId}@example.com`, password: 'Passw0rd!', firstName: 'E', lastName: tag, organizationName: `${ORG_PREFIX} ${tag}` },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { token: string; user: { id: string; organizationId: string } };
}
const client = (token: string) => request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });

async function member(role: Role) {
  const user = await register(role.toLowerCase());
  await prisma.user.update({ where: { id: user.user.id }, data: { role, organizationId: orgId } });
  return client(user.token);
}

const artifactPath = (artifact: { id: string }, executionId = run.id) => `automation/executions/${executionId}/artifacts/${artifact.id}`;
const list = async (query = '') => {
  const res = await admin.get(`projects/${projectId}/evidence${query}`);
  expect(res.status()).toBe(200);
  return { total: Number(res.headers()['x-total-count']), runIds: ((await res.json()) as Array<{ runId: string }>).map((item) => item.runId) };
};

test.beforeAll(async () => {
  anon = await request.newContext({ baseURL: API });
  const a = await register('admin');
  orgId = a.user.organizationId;
  admin = await client(a.token);
  viewer = await member('VIEWER');
  other = await client((await register('other')).token);

  projectId = (await (await admin.post('projects', { data: { name: 'Evidence' } })).json()).id;
  environmentId = (await (await admin.post(`projects/${projectId}/environments`, { data: { name: 'QA' } })).json()).id;
  suiteId = (await prisma.automationProject.create({ data: { name: 'Suite', framework: 'PLAYWRIGHT', projectId } })).id;

  const seeded = await seedRun(
    { runId: 'RUN-001', automationProjectId: suiteId, environmentId, logs: 'token: ***', createdAt: new Date('2026-01-01') },
    [{ name: 'screenshot', content: PNG, testTitle: 'login' }, { name: 'trace', content: TRACE }, { name: 'page.html', content: Buffer.from('<script>alert(1)</script>') }],
    true,
  );
  run = seeded.run;
  [screenshot, trace, text] = seeded.items;
  emptyRun = (await seedRun({ runId: 'RUN-002', automationProjectId: suiteId, status: 'PASSED', createdAt: new Date('2026-01-02') })).run;
  const odd = await seedRun({ runId: 'RUN-003', automationProjectId: suiteId, artifacts: { unexpected: ['shape'] }, createdAt: new Date('2026-01-03') });
  executionIds.push(run.id, emptyRun.id, odd.run.id);
});

test.afterAll(async () => {
  await Promise.all([anon, admin, viewer, other].map((context) => context?.dispose()));
  await prisma.organization.deleteMany({ where: { name: { startsWith: ORG_PREFIX } } });
  await Promise.all(executionIds.map((id) => evidenceStore.removeExecution(id)));
  await prisma.$disconnect();
});

test('list_runsWithAndWithoutFiles_neverContainsFabricatedArtifacts', async () => {
  const items = await (await admin.get(`projects/${projectId}/evidence`)).json();

  expect(items.map((item: { runId: string }) => item.runId)).toEqual(['RUN-003', 'RUN-002', 'RUN-001']);
  expect(items[0].artifacts).toEqual([]);
  expect(items[1].artifacts).toEqual([]);
  expect(items[2]).toMatchObject({ secretsInRun: true, projectName: 'Suite', environmentName: 'QA' });
  expect(items[2].artifacts.map((artifact: { type: string }) => artifact.type)).toEqual(['screenshot', 'trace', 'text']);
  expect(items[2]).not.toHaveProperty('logs');
});

test('list_filtersAndPaging_areAppliedByTheServer', async () => {
  expect(await list('?artifact=any')).toEqual({ total: 1, runIds: ['RUN-001'] });
  expect(await list('?artifact=trace')).toEqual({ total: 1, runIds: ['RUN-001'] });
  expect(await list('?artifact=video')).toEqual({ total: 0, runIds: [] });
  expect(await list('?status=PASSED')).toEqual({ total: 1, runIds: ['RUN-002'] });
  expect(await list(`?environmentId=${environmentId}`)).toEqual({ total: 1, runIds: ['RUN-001'] });
  expect(await list('?environmentId=none')).toEqual({ total: 2, runIds: ['RUN-003', 'RUN-002'] });
  expect(await list('?q=run-003')).toEqual({ total: 1, runIds: ['RUN-003'] });
  expect(await list(`?automationProjectId=${suiteId}&limit=1&offset=1`)).toEqual({ total: 3, runIds: ['RUN-002'] });
});

test('list_invalidQuery_returns400', async () => {
  for (const query of ['?status=BROKEN', '?artifact=exe', '?limit=0', '?offset=-1']) {
    expect((await admin.get(`projects/${projectId}/evidence${query}`)).status(), query).toBe(400);
  }
});

test('detail_run_containsMaskedLogAndArtifacts', async () => {
  const detail = await (await viewer.get(`automation/executions/${run.id}/evidence`)).json();
  expect(detail).toMatchObject({ executionId: run.id, logs: 'token: ***', projectId });
  expect(detail.artifacts[1]).toMatchObject({ type: 'trace', restricted: true });
});

test('download_screenshot_isInlineAndLockedDown', async () => {
  const res = await viewer.get(artifactPath(screenshot));

  expect(res.status()).toBe(200);
  expect(await res.body()).toEqual(PNG);
  const headers = res.headers();
  expect(headers['content-type']).toBe('image/png');
  expect(headers['content-length']).toBe(String(PNG.length));
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['content-disposition']).toBe(`inline; filename="RUN-001-screenshot-${screenshot.id.slice(0, 8)}.png"`);
  expect(headers['content-security-policy']).toContain("default-src 'none'");
  expect(headers['cache-control']).toContain('no-store');
});

test('download_htmlAttachment_isPlainTextAttachment', async () => {
  const res = await admin.get(artifactPath(text));
  expect(res.headers()['content-type']).toBe('text/plain; charset=utf-8');
  expect(res.headers()['content-disposition']).toMatch(/^attachment; filename="RUN-001-text-[0-9a-f]{8}\.txt"$/);
});

test('download_trace_isForbiddenForViewersOnly', async () => {
  const forbidden = await viewer.get(artifactPath(trace));
  expect(forbidden.status()).toBe(403);
  expect((await forbidden.json()).error).toContain('session data');

  const allowed = await admin.get(artifactPath(trace));
  expect(allowed.status()).toBe(200);
  expect(allowed.headers()['content-type']).toBe('application/zip');
  expect(allowed.headers()['content-disposition']).toMatch(/^attachment;/);
});

test('evidence_otherOrganizationOrAnonymous_isRefused', async () => {
  for (const url of [`projects/${projectId}/evidence`, `automation/executions/${run.id}/evidence`, artifactPath(screenshot)]) {
    expect((await other.get(url)).status(), url).toBe(404);
    expect((await anon.get(url)).status(), url).toBe(401);
  }
});

test('download_unknownIds_return404', async () => {
  for (const url of [
    artifactPath({ id: randomUUID() }),
    artifactPath({ id: '..%2F..%2F.env' }),
    artifactPath(screenshot, emptyRun.id), // belongs to another run
    artifactPath(screenshot, 'not-an-id'),
    artifactPath(screenshot, '%00'),
  ]) {
    expect((await admin.get(url)).status(), url).toBe(404);
  }
});

test('download_fileChangedOrDeletedOnDisk_isNotServed', async () => {
  const file = path.join(evidenceStore.root, run.id, `${text.id}.txt`);

  await fs.writeFile(file, '<script>alert(2)</script>'); // same length
  const changed = await admin.get(artifactPath(text));
  expect(changed.status()).toBe(500);
  expect((await changed.json()).error).toContain('changed or damaged');

  await fs.rm(file);
  const missing = await admin.get(artifactPath(text));
  expect(missing.status()).toBe(404);
  expect((await missing.json()).error).toBe('The file is no longer stored');
});

// Opt-in: needs a worker that cleans up often, which the shared configuration does not start. Run with:
//   EVIDENCE_CLEANUP_INTERVAL_MS=3000 node scripts/e2e.mjs evidence-api
test('retention_expiredRun_losesItsFilesButKeepsTheList', async () => {
  test.skip(!process.env.EVIDENCE_CLEANUP_INTERVAL_MS, 'opt-in: set EVIDENCE_CLEANUP_INTERVAL_MS');
  const expired = await seedRun(
    { runId: 'RUN-004', automationProjectId: suiteId, createdAt: new Date('2020-01-01'), endTime: new Date('2020-01-01') },
    [{ name: 'screenshot', content: PNG }],
  );
  executionIds.push(expired.run.id);

  const evidence = async () => (await admin.get(`automation/executions/${expired.run.id}/evidence`)).json();
  await expect.poll(async () => (await evidence()).artifacts[0].unavailableReason, { timeout: 30_000 }).toBe('EXPIRED');
  await expect.poll(async () => (await evidenceStore.listExecutions()).some(({ executionId }) => executionId === expired.run.id)).toBe(false);
  expect((await admin.get(artifactPath(expired.items[0], expired.run.id))).status()).toBe(404);
});
