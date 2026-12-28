import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { prisma, type Role } from '@proofloop/prisma';

/**
 * Module 2 Requirement Intelligence backend: detail, edit, delete, acceptance criteria, status
 * workflow, list filters, module rename/delete, quality analysis, coverage gaps and CSV export.
 */

const API = `${API_ORIGIN}/api/`;
const runId = Date.now();
const ORG_PREFIX = `E2E ReqLife ${runId}`;
const UNKNOWN = '00000000-0000-0000-0000-000000000000';

test.describe.configure({ mode: 'serial' });

let anon: APIRequestContext;
let admin: APIRequestContext;
let lead: APIRequestContext;
let engineer: APIRequestContext;
let viewer: APIRequestContext;
let other: APIRequestContext;
let orgAId: string;
let projectId: string;
let moduleId: string;

async function register(tag: string) {
  const res = await anon.post('auth/register', {
    data: { email: `e2e-reqlife-${tag}-${runId}@example.com`, password: 'Passw0rd!', firstName: 'R', lastName: tag, organizationName: `${ORG_PREFIX} ${tag}` },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { token: string; user: { id: string; organizationId: string } };
}
const client = (token: string) => request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });

async function memberOfOrgA(role: Role) {
  const u = await register(role.toLowerCase());
  await prisma.user.update({ where: { id: u.user.id }, data: { role, organizationId: orgAId } });
  return client(u.token);
}

async function created(ctx: APIRequestContext, url: string, data: object) {
  const res = await ctx.post(url, { data });
  expect(res.status(), await res.text()).toBe(201);
  return res.json();
}

const clear = {
  title: 'Password reset link',
  description: 'The system shall email a password reset link to the registered address within 60 seconds.',
  priority: 'HIGH',
  businessCriticality: 'HIGH',
};
const newRequirement = (reqId: string, extra: object = {}, inModule = moduleId) =>
  created(admin, `modules/${inModule}/requirements`, { ...clear, title: `${clear.title} ${reqId}`, reqId, ...extra });
const newTestCase = (tcId: string, extra: object = {}) =>
  created(admin, `projects/${projectId}/test-cases`, { tcId, title: `${tcId} title`, priority: 'HIGH', testType: 'UI', automationStatus: 'MANUAL', ...extra });
const auditActions = async (entityId: string) =>
  (await prisma.auditLog.findMany({ where: { entityId }, orderBy: { createdAt: 'asc' } })).map((entry) => entry.action);

test.beforeAll(async () => {
  anon = await request.newContext({ baseURL: API });
  const a = await register('admin');
  orgAId = a.user.organizationId;
  admin = await client(a.token);
  lead = await memberOfOrgA('QA_LEAD');
  engineer = await memberOfOrgA('QA_ENGINEER');
  viewer = await memberOfOrgA('VIEWER');
  other = await client((await register('other')).token);
  projectId = (await created(admin, 'projects', { name: 'Lifecycle' })).id;
  moduleId = (await created(admin, `projects/${projectId}/modules`, { name: 'Accounts' })).id;
});

test.afterAll(async () => {
  await Promise.all([anon, admin, lead, engineer, viewer, other].map((c) => c?.dispose()));
  const orgs = { name: { startsWith: ORG_PREFIX } };
  await prisma.defect.deleteMany({ where: { project: { organization: orgs } } });
  await prisma.organization.deleteMany({ where: orgs });
  await prisma.$disconnect();
});

// ---------- Access ----------

test('access_viewer_readsButCannotWrite', async () => {
  const { id } = await newRequirement('REQ-ACCESS');
  expect((await viewer.get(`requirements/${id}`)).status()).toBe(200);
  expect((await viewer.get(`requirements/${id}/quality`)).status()).toBe(200);
  expect((await viewer.get(`requirements/${id}/acceptance-criteria`)).status()).toBe(200);
  expect((await viewer.patch(`requirements/${id}`, { data: { title: 'x' } })).status()).toBe(403);
  expect((await viewer.patch(`requirements/${id}/status`, { data: { status: 'IN_REVIEW' } })).status()).toBe(403);
  expect((await viewer.post(`requirements/${id}/acceptance-criteria`, { data: { description: 'x' } })).status()).toBe(403);
  expect((await viewer.delete(`requirements/${id}`)).status()).toBe(403);
  expect((await viewer.patch(`modules/${moduleId}`, { data: { name: 'x' } })).status()).toBe(403);
  expect((await viewer.delete(`modules/${moduleId}`)).status()).toBe(403);
});

test('access_engineer_editsButCannotDelete', async () => {
  const { id } = await newRequirement('REQ-ENG');
  expect((await engineer.patch(`requirements/${id}`, { data: { priority: 'LOW' } })).status()).toBe(200);
  expect((await engineer.delete(`requirements/${id}`)).status()).toBe(403);
  expect((await engineer.delete(`modules/${moduleId}?force=true`)).status()).toBe(403);
});

test('access_otherOrganization_gets404OnEveryRoute', async () => {
  const { id, acceptanceCriteria } = await newRequirement('REQ-TENANT', { acceptanceCriteria: [{ description: 'Mine' }] });
  const criterion = `requirements/${id}/acceptance-criteria/${acceptanceCriteria[0].id}`;
  const responses = await Promise.all([
    other.get(`requirements/${id}`),
    other.patch(`requirements/${id}`, { data: { title: 'stolen' } }),
    other.patch(`requirements/${id}/status`, { data: { status: 'IN_REVIEW' } }),
    other.delete(`requirements/${id}`),
    other.get(`requirements/${id}/quality`),
    other.get(`requirements/${id}/acceptance-criteria`),
    other.post(`requirements/${id}/acceptance-criteria`, { data: { description: 'x' } }),
    other.patch(criterion, { data: { description: 'x' } }),
    other.delete(criterion),
    other.get(`projects/${projectId}/requirements/quality`),
    other.get(`projects/${projectId}/traceability/gaps`),
    other.get(`projects/${projectId}/traceability/export`),
    other.patch(`modules/${moduleId}`, { data: { name: 'stolen' } }),
    other.delete(`modules/${moduleId}?force=true`),
  ]);
  expect(responses.map((res) => res.status())).toEqual(responses.map(() => 404));
  expect((await (await admin.get(`requirements/${id}`)).json()).acceptanceCriteria).toHaveLength(1);
});

test('access_noToken_gets401', async () => {
  expect((await anon.get(`requirements/${UNKNOWN}`)).status()).toBe(401);
  expect((await anon.get(`projects/${projectId}/traceability/export`)).status()).toBe(401);
});

// ---------- Edit and criteria ----------

test('create_withCriteria_storesThemTrimmedInOrder', async () => {
  const body = await newRequirement('REQ-CRIT', { acceptanceCriteria: [{ description: ' First ' }, { description: 'Second' }, { description: 'Third' }] });
  expect(body.status).toBe('DRAFT');
  const list = await (await viewer.get(`requirements/${body.id}/acceptance-criteria`)).json();
  expect(list.map((item: { description: string }) => item.description)).toEqual(['First', 'Second', 'Third']);
});

test('update_fullForm_syncsCriteriaAndIgnoresReqIdAndStatus', async () => {
  const { id, acceptanceCriteria: [first, second] } = await newRequirement('REQ-EDIT', { acceptanceCriteria: [{ description: 'Keep' }, { description: 'Drop' }] });

  const res = await engineer.patch(`requirements/${id}`, {
    data: { title: ' New title ', reqId: 'REQ-HACK', status: 'APPROVED', acceptanceCriteria: [{ id: first.id, description: 'Kept' }, { description: 'Added' }] },
  });

  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body).toMatchObject({ reqId: 'REQ-EDIT', title: 'New title', status: 'DRAFT', description: clear.description });
  expect(body.acceptanceCriteria.map((c: { description: string }) => c.description)).toEqual(['Kept', 'Added']);
  expect(body.acceptanceCriteria.map((c: { id: string }) => c.id)).not.toContain(second.id);
  expect(await auditActions(id)).toEqual(['requirement.created', 'requirement.updated']);
});

test('update_criterionOfAnotherRequirement_isRejectedWithoutChanges', async () => {
  const mine = await newRequirement('REQ-OWN');
  const foreign = await newRequirement('REQ-FOREIGN', { acceptanceCriteria: [{ description: 'Foreign' }] });
  const res = await admin.patch(`requirements/${mine.id}`, { data: { title: 'Changed', acceptanceCriteria: [{ id: foreign.acceptanceCriteria[0].id, description: 'Moved' }] } });
  expect(res.status()).toBe(400);
  expect((await (await admin.get(`requirements/${mine.id}`)).json()).title).toBe(mine.title);
  expect((await (await admin.get(`requirements/${foreign.id}`)).json()).acceptanceCriteria[0].description).toBe('Foreign');
});

test('update_blankValues_return400WithFieldMessages', async () => {
  const { id } = await newRequirement('REQ-BLANK');
  const res = await admin.patch(`requirements/${id}`, { data: { title: '  ', acceptanceCriteria: [{ description: ' ' }] } });
  expect(res.status()).toBe(400);
  const { details } = await res.json();
  expect(details).toEqual({ title: ['Title is required'], acceptanceCriteria: ['Acceptance criterion is required'] });
});

test('criteria_addEditRemove_worksOneByOne', async () => {
  const { id } = await newRequirement('REQ-ONE');
  const url = `requirements/${id}/acceptance-criteria`;
  const added = await created(engineer, url, { description: 'Works' });
  expect((await engineer.post(url, { data: { description: ' ' } })).status()).toBe(400);
  expect(await (await engineer.patch(`${url}/${added.id}`, { data: { description: 'Works well' } })).json()).toMatchObject({ id: added.id, description: 'Works well' });
  expect((await engineer.patch(`${url}/${UNKNOWN}`, { data: { description: 'x' } })).status()).toBe(404);
  expect((await engineer.delete(`${url}/${added.id}`)).status()).toBe(204);
  expect((await engineer.delete(`${url}/${added.id}`)).status()).toBe(404);
  expect(await (await viewer.get(url)).json()).toEqual([]);
});

// ---------- Status workflow ----------

const setStatus = (ctx: APIRequestContext, id: string, status: string) => ctx.patch(`requirements/${id}/status`, { data: { status } });

async function approvedRequirement(reqId: string) {
  const requirement = await newRequirement(reqId, { acceptanceCriteria: [{ description: 'Checked' }] });
  await setStatus(engineer, requirement.id, 'IN_REVIEW');
  expect((await setStatus(lead, requirement.id, 'APPROVED')).status()).toBe(200);
  return requirement;
}

test('status_reviewAndApproval_followsWorkflowAndRoles', async () => {
  const { id } = await newRequirement('REQ-FLOW');
  expect((await setStatus(admin, id, 'APPROVED')).status()).toBe(409); // not reviewed
  expect((await setStatus(admin, id, 'DONE')).status()).toBe(400);
  expect(await (await setStatus(engineer, id, 'IN_REVIEW')).json()).toMatchObject({ status: 'IN_REVIEW' });
  expect((await setStatus(engineer, id, 'APPROVED')).status()).toBe(403);
  expect(await (await setStatus(lead, id, 'APPROVED')).json()).toMatchObject({ status: 'APPROVED' });
  expect((await setStatus(lead, id, 'IN_REVIEW')).status()).toBe(409);
  expect(await (await setStatus(engineer, id, 'DRAFT')).json()).toMatchObject({ status: 'DRAFT' });
  expect(await auditActions(id)).toEqual(['requirement.created', ...Array(3).fill('requirement.status_changed')]);
});

test('status_approvedAndContentEdited_returnsToDraft', async () => {
  const byText = await approvedRequirement('REQ-APP-1');
  const byCriterion = await approvedRequirement('REQ-APP-2');
  expect(await (await engineer.patch(`requirements/${byText.id}`, { data: { description: 'Another text' } })).json()).toMatchObject({ status: 'DRAFT' });
  await engineer.post(`requirements/${byCriterion.id}/acceptance-criteria`, { data: { description: 'More' } });
  expect(await (await engineer.get(`requirements/${byCriterion.id}`)).json()).toMatchObject({ status: 'DRAFT' });
});

test('status_approvedAndOnlyPriorityOrNothingChanged_staysApproved', async () => {
  const { id, title, description } = await approvedRequirement('REQ-APP-3');
  expect(await (await engineer.patch(`requirements/${id}`, { data: { priority: 'LOW', title, description } })).json()).toMatchObject({ status: 'APPROVED', priority: 'LOW' });
});

// ---------- Delete ----------

test('delete_requirement_cascadesRisksAndCriteriaAndUnlinksTests', async () => {
  const { id } = await newRequirement('REQ-DEL', { acceptanceCriteria: [{ description: 'Gone' }] });
  await created(admin, `requirements/${id}/risks`, { title: 'R', description: 'd', probability: 2, impact: 2 });
  const tc = await newTestCase('TC-DEL', { requirementId: id });

  expect((await lead.delete(`requirements/${id}`)).status()).toBe(204);

  expect((await admin.get(`requirements/${id}`)).status()).toBe(404);
  expect((await admin.delete(`requirements/${id}`)).status()).toBe(404);
  expect(await prisma.risk.count({ where: { requirementId: id } })).toBe(0);
  expect(await prisma.acceptanceCriteria.count({ where: { requirementId: id } })).toBe(0);
  expect((await prisma.testCase.findUniqueOrThrow({ where: { id: tc.id } })).requirementId).toBeNull();
  const entry = await prisma.auditLog.findFirstOrThrow({ where: { entityId: id, action: 'requirement.deleted' } });
  expect(entry.details).toMatchObject({ reqId: 'REQ-DEL', deletedRisks: 1, deletedCriteria: 1, unlinkedTestCases: 1 });
});

test('module_rename_validatesAndRejectsDuplicateName', async () => {
  const temp = await created(admin, `projects/${projectId}/modules`, { name: 'Temp', description: 'Old' });
  expect(await (await engineer.patch(`modules/${temp.id}`, { data: { name: ' Billing ', description: '' } })).json()).toMatchObject({ name: 'Billing', description: null });
  expect((await admin.patch(`modules/${temp.id}`, { data: { name: 'Accounts' } })).status()).toBe(409);
  expect((await admin.patch(`modules/${temp.id}`, { data: { name: ' ' } })).status()).toBe(400);
  expect((await lead.delete(`modules/${temp.id}`)).status()).toBe(204); // empty: no force needed
  expect(await auditActions(temp.id)).toEqual(expect.arrayContaining(['module.updated', 'module.deleted']));
});

test('module_deleteWithRequirements_needsForce', async () => {
  const full = await created(admin, `projects/${projectId}/modules`, { name: 'Full' });
  const requirement = await newRequirement('REQ-FULL', {}, full.id);
  const blocked = await lead.delete(`modules/${full.id}`);
  expect(blocked.status()).toBe(409);
  expect(await blocked.json()).toMatchObject({ requirementCount: 1 });
  expect((await lead.delete(`modules/${full.id}?force=yes`)).status()).toBe(400);
  expect((await admin.get(`requirements/${requirement.id}`)).status()).toBe(200);
  expect((await lead.delete(`modules/${full.id}?force=true`)).status()).toBe(204);
  expect((await admin.get(`requirements/${requirement.id}`)).status()).toBe(404);
});

// ---------- Lists, analysis, traceability (own project with known content) ----------

test.describe('analysis project', () => {
  let analysisId: string;
  let modA: string;
  let modB: string;
  const ids: Record<string, string> = {};

  test.beforeAll(async () => {
    analysisId = (await created(admin, 'projects', { name: 'Analysis' })).id;
    modA = (await created(admin, `projects/${analysisId}/modules`, { name: 'Alpha' })).id;
    modB = (await created(admin, `projects/${analysisId}/modules`, { name: 'Beta' })).id;
    const criteria = [{ description: 'The email arrives within 60 seconds.' }];
    ids.clear = (await created(admin, `modules/${modA}/requirements`, { ...clear, reqId: 'REQ-1', acceptanceCriteria: criteria })).id;
    ids.vague = (await created(admin, `modules/${modB}/requirements`, { ...clear, reqId: 'REQ-2', title: '=HYPERLINK("http://evil")', description: 'It should be fast.', priority: 'LOW' })).id;
    ids.a = (await created(admin, `modules/${modB}/requirements`, { ...clear, reqId: 'REQ-3', title: 'Order export', description: 'The user can export all orders to a CSV file.', acceptanceCriteria: criteria })).id;
    ids.b = (await created(admin, `modules/${modB}/requirements`, { ...clear, reqId: 'REQ-4', title: 'Export of orders', description: 'Users can export all orders to a CSV file.', acceptanceCriteria: criteria })).id;
    await setStatus(engineer, ids.clear, 'IN_REVIEW');
  });

  const list = async (url: string) => {
    const res = await viewer.get(url);
    expect(res.status(), url).toBe(200);
    return { total: res.headers()['x-total-count'], reqIds: ((await res.json()) as { reqId: string }[]).map((r) => r.reqId) };
  };

  test('list_projectFilters_areAppliedOnTheServer', async () => {
    const base = `projects/${analysisId}/requirements?limit=50`;
    expect(await list(base)).toEqual({ total: '4', reqIds: ['REQ-1', 'REQ-2', 'REQ-3', 'REQ-4'] });
    expect((await list(`${base}&q=EXPORT`)).reqIds).toEqual(['REQ-3', 'REQ-4']);
    expect((await list(`${base}&status=IN_REVIEW`)).reqIds).toEqual(['REQ-1']);
    expect((await list(`${base}&priority=LOW`)).reqIds).toEqual(['REQ-2']);
    expect((await list(`${base}&moduleId=${modA}`)).reqIds).toEqual(['REQ-1']);
    expect((await list(`${base}&moduleId=${moduleId}`)).reqIds).toEqual([]); // module of another project
    expect(await list(`projects/${analysisId}/requirements?limit=2&offset=2`)).toEqual({ total: '4', reqIds: ['REQ-3', 'REQ-4'] });
  });

  test('list_moduleFiltersAndPaging_countAllMatches', async () => {
    expect(await list(`modules/${modB}/requirements?limit=1&offset=1`)).toEqual({ total: '3', reqIds: ['REQ-3'] });
    expect((await list(`modules/${modB}/requirements?q=req-2`)).reqIds).toEqual(['REQ-2']);
  });

  test('list_invalidQuery_returns400', async () => {
    for (const query of ['limit=0', 'limit=201', 'offset=-1', 'status=DONE', 'priority=URGENT']) {
      expect((await viewer.get(`projects/${analysisId}/requirements?${query}`)).status(), query).toBe(400);
    }
  });

  test('quality_perRequirement_explainsScore', async () => {
    const good = await (await viewer.get(`requirements/${ids.clear}/quality`)).json();
    expect(good).toMatchObject({ method: 'rule-based', score: 100, findings: [], duplicates: [] });

    const bad = await (await viewer.get(`requirements/${ids.vague}/quality`)).json();
    expect(bad.findings.map((f: { ruleId: string }) => f.ruleId)).toEqual(['missing-acceptance-criteria', 'too-short', 'unmeasurable-term', 'undefined-actor']);
    expect(bad.score).toBe(100 - 25 - 15 - 8 - 5);

    const duplicate = await (await viewer.get(`requirements/${ids.a}/quality`)).json();
    expect(duplicate.duplicates).toMatchObject([{ id: ids.b, reqId: 'REQ-4' }]);
  });

  test('quality_perProject_matchesSingleReports', async () => {
    const report = await (await viewer.get(`projects/${analysisId}/requirements/quality`)).json();
    expect(report).toMatchObject({ method: 'rule-based', analysedCount: 4 });
    expect(report.requirements.map((r: { reqId: string; score: number }) => [r.reqId, r.score])).toEqual([['REQ-1', 100], ['REQ-2', 47], ['REQ-3', 80], ['REQ-4', 80]]);
    expect(report.averageScore).toBe(77);
    expect(report.byRule[0]).toMatchObject({ ruleId: 'duplicate-requirement', requirements: 2 });
  });

  test('quality_emptyProject_hasNoInventedScore', async () => {
    const empty = await created(admin, 'projects', { name: 'Empty' });
    expect(await (await viewer.get(`projects/${empty.id}/requirements/quality`)).json()).toMatchObject({ averageScore: null, analysedCount: 0, requirements: [] });
    expect(await (await viewer.get(`projects/${empty.id}/traceability/gaps`)).json()).toMatchObject({ coveragePercent: null, totalRequirements: 0 });
  });

  test('traceability_gapsLatestResultsAndExport_agree', async () => {
    // Arrange: TC-1 failed first and passed later, TC-SOLO has no requirement.
    const tc = (tcId: string, extra: object = {}) =>
      created(admin, `projects/${analysisId}/test-cases`, { tcId, title: '-2+3', priority: 'HIGH', testType: 'UI', automationStatus: 'MANUAL', ...extra });
    const linked = await tc('TC-1', { requirementId: ids.clear });
    const solo = await tc('TC-SOLO');
    for (const [cycleId, status, day] of [['CYC-NEW', 'PASSED', 2], ['CYC-OLD', 'FAILED', 1], ['CYC-OPEN', 'PENDING', null]] as const) {
      await prisma.testCycle.create({
        data: {
          cycleId, name: cycleId, projectId: analysisId,
          executions: { create: { testCaseId: linked.id, status, executedAt: day ? new Date(Date.UTC(2026, 0, day)) : null } },
        },
      });
    }

    // Act
    const matrix = await (await viewer.get(`projects/${analysisId}/traceability`)).json();
    const gaps = await (await viewer.get(`projects/${analysisId}/traceability/gaps`)).json();
    const file = await viewer.get(`projects/${analysisId}/traceability/export`);

    // Assert
    expect(matrix[0]).toMatchObject({ reqId: 'REQ-1', latestResults: [{ testCaseId: linked.id, status: 'PASSED', cycleId: 'CYC-NEW', executedAt: '2026-01-02T00:00:00.000Z' }] });
    expect(matrix[1].latestResults).toEqual([]);

    expect(gaps).toMatchObject({ totalRequirements: 4, coveragePercent: 25 });
    expect(gaps.requirementsWithoutTests.map((r: { reqId: string }) => r.reqId)).toEqual(['REQ-2', 'REQ-3', 'REQ-4']);
    expect(gaps.testCasesWithoutRequirement).toMatchObject([{ id: solo.id, tcId: 'TC-SOLO', latestResult: null }]);

    expect(file.headers()['content-type']).toContain('text/csv');
    expect(file.headers()['content-disposition']).toContain('attachment');
    const lines = (await file.text()).replace('\uFEFF', '').trimEnd().split('\r\n');
    expect(lines).toHaveLength(1 + 4 + 1);
    expect(lines[1]).toBe("Alpha,REQ-1,Password reset link,IN_REVIEW,HIGH,HIGH,,TC-1,'-2+3,UI,MANUAL,PASSED,2026-01-02T00:00:00.000Z,");
    expect(lines[2]).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(lines[5]).toBe(",,,,,,,TC-SOLO,'-2+3,UI,MANUAL,NOT RUN,,");
  });
});
