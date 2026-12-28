import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { prisma, type Role } from '@proofloop/prisma';

/**
 * Defect Intelligence: workflow, assigned Bug IDs, concurrent edits, delete, comments, history,
 * filters and sorting, duplicate detection, trends, CSV export.
 */

const API = `${API_ORIGIN}/api/`;
const runId = Date.now();
const ORG_PREFIX = `E2E DefFlow ${runId}`;
const DAY_MS = 86_400_000;

interface Client {
  ctx: APIRequestContext;
  id: string;
}
type DefectBody = { id: string; bugId: string; status: string; updatedAt: string; closedAt: string | null; allowedTransitions: string[] };

let anon: APIRequestContext;
let admin: Client;
let lead: Client;
let engineer: Client;
let viewer: Client;
let other: Client;
let orgId: string;

async function register(tag: string) {
  const res = await anon.post('auth/register', {
    data: { email: `e2e-defflow-${tag}-${runId}@example.com`, password: 'Passw0rd!', firstName: 'D', lastName: tag, organizationName: `${ORG_PREFIX} ${tag}` },
  });
  expect(res.status()).toBe(201);
  const { token, user } = (await res.json()) as { token: string; user: { id: string; organizationId: string } };
  const ctx = await request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
  return { ctx, id: user.id, organizationId: user.organizationId };
}

async function member(role: Role): Promise<Client> {
  const user = await register(role.toLowerCase());
  await prisma.user.update({ where: { id: user.id }, data: { role, organizationId: orgId } });
  return user;
}

async function newProject(): Promise<string> {
  const res = await admin.ctx.post('projects', { data: { name: 'Flow' } });
  expect(res.status()).toBe(201);
  return (await res.json()).id;
}

async function newDefect(projectId: string, over: Record<string, unknown> = {}, by: Client = admin): Promise<DefectBody> {
  const res = await by.ctx.post(`projects/${projectId}/defects`, { data: { title: 'Login fails', description: 'Rejected', severity: 'HIGH', ...over } });
  expect(res.status()).toBe(201);
  return res.json();
}

const patch = (id: string, data: Record<string, unknown>, by: Client = admin) => by.ctx.patch(`defects/${id}`, { data });
const bugIds = async (url: string) => ((await (await viewer.ctx.get(url)).json()) as DefectBody[]).map((d) => d.bugId);

test.beforeAll(async () => {
  anon = await request.newContext({ baseURL: API });
  const a = await register('admin');
  admin = a;
  orgId = a.organizationId;
  lead = await member('QA_LEAD');
  engineer = await member('QA_ENGINEER');
  viewer = await member('VIEWER');
  other = await register('other');
});

test.afterAll(async () => {
  await Promise.all([anon, admin?.ctx, lead?.ctx, engineer?.ctx, viewer?.ctx, other?.ctx].map((c) => c?.dispose()));
  // Defects first: Defect.reporter is onDelete: Restrict (ISSUE-LOG DEF-02).
  const orgs = { name: { startsWith: ORG_PREFIX } };
  await prisma.defect.deleteMany({ where: { project: { organization: orgs } } });
  await prisma.organization.deleteMany({ where: orgs });
  await prisma.$disconnect();
});

test('workflow_closeAndReopen_setsAndClearsClosedAtAndRejectsSkippedStates', async () => {
  const defect = await newDefect(await newProject());
  expect(defect.allowedTransitions).toEqual(['IN_PROGRESS', 'CLOSED']);
  expect(defect.closedAt).toBeNull();

  const skipped = await patch(defect.id, { status: 'IN_REVIEW' });
  expect(skipped.status()).toBe(400);
  expect((await skipped.json()).details).toEqual({ status: ['Status cannot change from OPEN to IN_REVIEW'] });

  for (const status of ['IN_PROGRESS', 'IN_REVIEW', 'CLOSED']) expect((await patch(defect.id, { status })).status()).toBe(200);
  const closed = await (await viewer.ctx.get(`defects/${defect.id}`)).json();
  expect(closed.closedAt).not.toBeNull();

  const edited = await (await patch(defect.id, { status: 'CLOSED', title: 'Renamed' })).json();
  expect(edited.closedAt).toBe(closed.closedAt); // editing a closed defect keeps its closing date

  const reopened = await (await patch(defect.id, { status: 'OPEN' })).json();
  expect(reopened).toMatchObject({ status: 'OPEN', closedAt: null });
});

test('create_withStatusClosed_setsClosedAt', async () => {
  const defect = await newDefect(await newProject(), { status: 'CLOSED' });
  expect(defect.closedAt).not.toBeNull();
});

test('create_withoutBugId_assignsNextNumberEvenConcurrently', async () => {
  const projectId = await newProject();
  await newDefect(projectId, { bugId: 'BUG-007' });
  await newDefect(projectId, { bugId: 'BUG-99999999999999999999' }); // typed by hand: ignored by the sequence

  const created = await Promise.all([1, 2, 3, 4].map(() => newDefect(projectId)));

  expect(created.map((d) => d.bugId).sort()).toEqual(['BUG-008', 'BUG-009', 'BUG-010', 'BUG-011']);
});

test('update_withOutdatedVersion_returns409AndKeepsTheFirstEdit', async () => {
  const defect = await newDefect(await newProject());
  const { updatedAt } = defect;

  const results = await Promise.all([
    patch(defect.id, { title: 'First', updatedAt }),
    patch(defect.id, { title: 'Second', updatedAt }, engineer),
  ]);

  expect(results.map((r) => r.status()).sort()).toEqual([200, 409]);
  const winner = await results.find((r) => r.status() === 200)!.json();
  expect((await (await admin.ctx.get(`defects/${defect.id}`)).json()).title).toBe(winner.title);
  expect((await patch(defect.id, { title: 'Third', updatedAt: winner.updatedAt })).status()).toBe(200);
  expect((await patch(defect.id, { title: 'x', updatedAt: 'yesterday' })).status()).toBe(400);
});

test('update_unchangedDeactivatedAssignee_isAccepted', async () => {
  const former = await register('former');
  await prisma.user.update({ where: { id: former.id }, data: { role: 'QA_ENGINEER', organizationId: orgId } });
  const defect = await newDefect(await newProject(), { assigneeId: former.id });
  await prisma.user.update({ where: { id: former.id }, data: { deletedAt: new Date() } });

  const kept = await patch(defect.id, { title: 'Still editable', assigneeId: former.id });
  await patch(defect.id, { assigneeId: '' });
  const assignedAgain = await patch(defect.id, { assigneeId: former.id });

  expect(kept.status()).toBe(200);
  expect(assignedAgain.status()).toBe(400);
  await former.ctx.dispose();
});

test('delete_byRole_onlyAdminAndLeadOfTheOrganization', async () => {
  const defect = await newDefect(await newProject());
  expect((await viewer.ctx.delete(`defects/${defect.id}`)).status()).toBe(403);
  expect((await engineer.ctx.delete(`defects/${defect.id}`)).status()).toBe(403);
  expect((await other.ctx.delete(`defects/${defect.id}`)).status()).toBe(404);

  expect((await lead.ctx.delete(`defects/${defect.id}`)).status()).toBe(204);

  expect((await admin.ctx.get(`defects/${defect.id}`)).status()).toBe(404);
  const entry = await prisma.auditLog.findFirstOrThrow({ where: { entityId: defect.id, action: 'defect.deleted' } });
  expect(entry).toMatchObject({ userId: lead.id, details: { bugId: 'BUG-001', title: 'Login fails' } });
});

test('comments_authorRules_authorEditsAndAdminDeletesAny', async () => {
  const url = `defects/${(await newDefect(await newProject())).id}/comments`;
  const created = await engineer.ctx.post(url, { data: { body: '  Seen on Safari  ' } });
  expect(created.status()).toBe(201);
  const comment = await created.json();
  expect(comment).toMatchObject({ body: 'Seen on Safari', author: { id: engineer.id, firstName: 'D' } });
  expect(comment.author.email).toBeUndefined();

  expect((await admin.ctx.patch(`${url}/${comment.id}`, { data: { body: 'x' } })).status()).toBe(403);
  expect((await lead.ctx.delete(`${url}/${comment.id}`)).status()).toBe(403);
  expect((await (await engineer.ctx.patch(`${url}/${comment.id}`, { data: { body: 'Also Firefox' } })).json()).body).toBe('Also Firefox');
  expect((await engineer.ctx.post(url, { data: { body: '   ' } })).status()).toBe(400);
  expect((await engineer.ctx.post(url, { data: { body: 'x'.repeat(5001) } })).status()).toBe(400);

  const list = await viewer.ctx.get(url);
  expect(list.headers()['x-total-count']).toBe('1');
  expect((await list.json())[0].body).toBe('Also Firefox');

  expect((await admin.ctx.delete(`${url}/${comment.id}`)).status()).toBe(204);
  expect((await admin.ctx.delete(`${url}/${comment.id}`)).status()).toBe(404);
});

test('comments_viewerOtherOrgOrOtherDefect_areRejected', async () => {
  const projectId = await newProject();
  const defect = await newDefect(projectId);
  const sibling = await newDefect(projectId);
  const url = `defects/${defect.id}/comments`;
  const { id } = await (await admin.ctx.post(url, { data: { body: 'Hi' } })).json();

  expect((await viewer.ctx.post(url, { data: { body: 'x' } })).status()).toBe(403);
  expect((await other.ctx.get(url)).status()).toBe(404);
  expect((await other.ctx.post(url, { data: { body: 'x' } })).status()).toBe(404);
  expect((await other.ctx.delete(`${url}/${id}`)).status()).toBe(404);
  expect((await admin.ctx.patch(`defects/${sibling.id}/comments/${id}`, { data: { body: 'x' } })).status()).toBe(404);
  expect((await anon.get(url)).status()).toBe(401);
});

test('history_afterChanges_listsFieldDiffsNewestFirstWithNames', async () => {
  const defect = await newDefect(await newProject());
  await patch(defect.id, { status: 'IN_PROGRESS', assigneeId: engineer.id }, lead);
  await patch(defect.id, { status: 'IN_PROGRESS' }); // nothing changed: not recorded

  const res = await viewer.ctx.get(`defects/${defect.id}/history`);

  expect(res.headers()['x-total-count']).toBe('2');
  const [updated, created] = await res.json();
  expect(created).toMatchObject({ action: 'defect.created', user: { id: admin.id }, changes: [] });
  expect(updated).toMatchObject({ action: 'defect.updated', user: { id: lead.id } });
  expect(updated.changes).toEqual(
    expect.arrayContaining([
      { field: 'status', from: 'OPEN', to: 'IN_PROGRESS' },
      { field: 'assignee', from: null, to: 'D qa_engineer' },
    ]),
  );
  expect((await other.ctx.get(`defects/${defect.id}/history`)).status()).toBe(404);
});

test('list_filtersAndSorting_returnMatchingPageAndTotal', async () => {
  const projectId = await newProject();
  const url = `projects/${projectId}/defects`;
  const tc = await (await admin.ctx.post(`projects/${projectId}/test-cases`, { data: { tcId: 'TC-1', title: 'T', priority: 'LOW', testType: 'UI', automationStatus: 'MANUAL' } })).json();
  await newDefect(projectId, { bugId: 'A', severity: 'LOW', assigneeId: engineer.id });
  await newDefect(projectId, { bugId: 'B', severity: 'CRITICAL', status: 'CLOSED' }, engineer);
  await newDefect(projectId, { bugId: 'C', severity: 'MEDIUM', status: 'IN_REVIEW', testCaseId: tc.id });
  const old = await newDefect(projectId, { bugId: 'D', severity: 'HIGH' });
  await prisma.defect.update({ where: { id: old.id }, data: { createdAt: new Date(Date.now() - 40 * DAY_MS) } });

  expect(await bugIds(`${url}?status=OPEN,IN_REVIEW`)).toEqual(['C', 'A', 'D']);
  expect(await bugIds(`${url}?severity=CRITICAL`)).toEqual(['B']);
  expect(await bugIds(`${url}?assigneeId=${engineer.id}`)).toEqual(['A']);
  expect(await bugIds(`${url}?assigneeId=none&reporterId=${engineer.id}`)).toEqual(['B']);
  expect(await bugIds(`${url}?testCaseId=${tc.id}`)).toEqual(['C']);
  expect(await bugIds(`${url}?age=31-90`)).toEqual(['D']);
  expect(await bugIds(`${url}?sort=severity&order=asc`)).toEqual(['B', 'D', 'C', 'A']);
  expect(await bugIds(`${url}?sort=status&order=desc`)).toEqual(['B', 'C', 'A', 'D']);
  expect(await bugIds(`${url}?sort=createdAt&order=asc`)).toEqual(['D', 'A', 'B', 'C']);

  const page = await viewer.ctx.get(`${url}?sort=severity&order=asc&limit=2&offset=1`);
  expect(page.headers()['x-total-count']).toBe('4');
  expect(((await page.json()) as DefectBody[]).map((d) => d.bugId)).toEqual(['D', 'C']);

  for (const query of ['status=DONE', 'severity=X', 'age=5', 'sort=password']) {
    expect((await viewer.ctx.get(`${url}?${query}`)).status()).toBe(400);
  }
});

test('similar_draftResemblesActiveDefect_returnsItButNotClosedOrForeignOnes', async () => {
  const projectId = await newProject();
  const url = `projects/${projectId}/defects/similar`;
  const match = await newDefect(projectId, { title: 'Login button does nothing on Safari' });
  await newDefect(projectId, { title: 'Login button does nothing', status: 'CLOSED' });
  await newDefect(projectId, { title: 'Avatar upload broken' });
  await newDefect(await newProject(), { title: 'Login button does nothing on Safari' });

  const result = await (await engineer.ctx.post(url, { data: { title: 'login buttons do nothing' } })).json();

  expect(result.map((d: DefectBody) => d.id)).toEqual([match.id]);
  expect(result[0]).toMatchObject({ bugId: match.bugId, status: 'OPEN' });
  expect(result[0].description).toBeUndefined();
  expect((await engineer.ctx.post(url, { data: { title: ' ' } })).status()).toBe(400);
  expect((await viewer.ctx.post(url, { data: { title: 'Login' } })).status()).toBe(403);
  expect((await other.ctx.post(url, { data: { title: 'Login' } })).status()).toBe(404);
});

test('trends_withoutClosedDefects_returnsNullMean', async () => {
  const projectId = await newProject();
  await newDefect(projectId, { severity: 'CRITICAL' });

  const trends = await (await viewer.ctx.get(`projects/${projectId}/defects/trends?weeks=4`)).json();

  expect(trends).toMatchObject({ activeCount: 1, resolvedCount: 0, meanHoursToResolve: null, reopenCount: 0 });
  expect(trends.weekly).toHaveLength(4);
  expect(trends.openBySeverity[0]).toEqual({ severity: 'CRITICAL', count: 1 });
});

test('trends_withClosedAndReopenedDefects_measuresThem', async () => {
  const projectId = await newProject();
  const url = `projects/${projectId}/defects/trends`;
  const closed = await newDefect(projectId);
  await prisma.defect.update({ where: { id: closed.id }, data: { createdAt: new Date(Date.now() - 2 * DAY_MS) } });
  await patch(closed.id, { status: 'CLOSED' });
  const reopened = await newDefect(projectId);
  for (const status of ['CLOSED', 'OPEN']) await patch(reopened.id, { status });

  const trends = await (await viewer.ctx.get(url)).json();

  expect(trends).toMatchObject({ weeks: 12, activeCount: 1, resolvedCount: 1, reopenCount: 1, reopenedDefects: 1 });
  expect(trends.meanHoursToResolve).toBeCloseTo(48, 0);
  expect((await viewer.ctx.get(`${url}?weeks=0`)).status()).toBe(400);
  expect((await other.ctx.get(url)).status()).toBe(404);
});

test('export_withFormulaAndFilter_returnsEscapedMatchingRows', async () => {
  const projectId = await newProject();
  await newDefect(projectId, { bugId: 'X-1', title: '=HYPERLINK("http://evil.example")', description: 'a, "b"' });
  await newDefect(projectId, { bugId: 'X-2', severity: 'LOW' });

  const res = await viewer.ctx.get(`projects/${projectId}/defects/export?severity=HIGH`);

  expect(res.headers()['content-type']).toBe('text/csv; charset=utf-8');
  expect(res.headers()['content-disposition']).toBe('attachment; filename="defects.csv"');
  const lines = (await res.body()).toString('utf8').trimEnd().split('\r\n');
  expect(lines).toHaveLength(2);
  expect(lines[0]).toContain('\uFEFF"Bug ID","Title"');
  expect(lines[1]).toContain(`"X-1","'=HYPERLINK(""http://evil.example"")","HIGH","OPEN","D admin",""`);
  expect(lines[1]).toContain('"a, ""b"""');
  expect((await other.ctx.get(`projects/${projectId}/defects/export`)).status()).toBe(404);
});

test('export_moreThanOneBatch_containsEveryRowOnce', async () => {
  const projectId = await newProject();
  await prisma.defect.createMany({
    data: Array.from({ length: 1001 }, (_, i) => ({ bugId: `N-${i}`, title: 't', description: 'd', severity: 'LOW', status: 'OPEN', projectId, reporterId: admin.id })),
  });

  const body = (await (await viewer.ctx.get(`projects/${projectId}/defects/export`)).body()).toString('utf8');

  expect(new Set(body.match(/^"N-\d+"/gm)).size).toBe(1001);
  expect(body.trimEnd().split('\r\n')).toHaveLength(1002);
});
