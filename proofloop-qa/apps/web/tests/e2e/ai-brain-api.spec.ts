import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { prisma, type Role } from '@proofloop/prisma';

/**
 * Module 7 AI QA Brain backend. The e2e stack has no AI provider, so generation always uses the
 * deterministic template generator; the provider client is covered by apps/api/test/ai-*.test.ts.
 */

const API = `${API_ORIGIN}/api/`;
const runId = Date.now();
const ORG_PREFIX = `E2E AiBrain ${runId}`;

test.describe.configure({ mode: 'serial' });

let anon: APIRequestContext;
let admin: APIRequestContext;
let engineer: APIRequestContext;
let viewer: APIRequestContext;
let other: APIRequestContext;
let projectId: string;
let moduleId: string;
let requirementId: string;

interface Draft {
  title: string;
  description: string;
  preconditions: string;
  technique: string;
  priority: string;
  testType: string;
  steps: { stepNumber: number; action: string; expectedResult: string }[];
  possibleDuplicate: { tcId: string; similarity: number } | null;
}
interface SavedCase {
  id: string;
  tcId: string;
  title: string;
  steps: { stepNumber: number }[];
}

async function register(tag: string) {
  const res = await anon.post('auth/register', {
    data: { email: `e2e-aibrain-${tag}-${runId}@example.com`, password: 'Passw0rd!', firstName: 'A', lastName: tag, organizationName: `${ORG_PREFIX} ${tag}` },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { token: string; user: { id: string; organizationId: string } };
}
const client = (token: string) => request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });

async function createRequirement(reqId: string, description: string) {
  const res = await admin.post(`modules/${moduleId}/requirements`, {
    data: { reqId, title: `Account rules ${reqId}`, description, priority: 'HIGH', businessCriticality: 'HIGH' },
  });
  expect(res.status()).toBe(201);
  return (await res.json()).id as string;
}

test.beforeAll(async () => {
  anon = await request.newContext({ baseURL: API });
  const a = await register('admin');
  admin = await client(a.token);
  const member = async (role: Role) => {
    const u = await register(role.toLowerCase());
    await prisma.user.update({ where: { id: u.user.id }, data: { role, organizationId: a.user.organizationId } });
    return client(u.token);
  };
  engineer = await member('QA_ENGINEER');
  viewer = await member('VIEWER');
  other = await client((await register('other')).token);

  projectId = (await (await admin.post('projects', { data: { name: 'AI Brain' } })).json()).id;
  moduleId = (await (await admin.post(`projects/${projectId}/modules`, { data: { name: 'Accounts' } })).json()).id;
  requirementId = await createRequirement('REQ-AI-1', 'The password must be between 8 and 64 characters. Users must confirm the password.');
});

test.afterAll(async () => {
  await Promise.all([anon, admin, engineer, viewer, other].map((c) => c?.dispose()));
  await prisma.organization.deleteMany({ where: { name: { startsWith: ORG_PREFIX } } });
  await prisma.$disconnect();
});

// ---------- autoSave regressions ----------

test('autoSave_afterAnEarlierTestCaseWasDeleted_allocatesUnusedIdsAndAllowedValues', async () => {
  // Arrange: TC-002 exists but TC-001 is gone, so "count + 1" would collide with TC-002.
  const { id } = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  await prisma.testCase.create({ data: { tcId: 'TC-002', title: 'Survivor', priority: 'LOW', testType: 'UI', automationStatus: 'MANUAL', projectId: id } });

  // Act
  const res = await engineer.post(`requirements/${requirementId}/ai/generate-test-cases`, { data: { autoSave: true } });

  // Assert
  expect(res.status()).toBe(200);
  const saved = (await res.json()).savedTestCases as SavedCase[];
  expect(saved.length).toBeGreaterThan(0);
  expect(saved.map((tc) => tc.tcId)).toEqual(saved.map((_, i) => `TC-${String(i + 3).padStart(3, '0')}`));
  const rows = await prisma.testCase.findMany({ where: { id: { in: saved.map((tc) => tc.id) } } });
  expect(new Set(rows.map((r) => r.automationStatus))).toEqual(new Set(['MANUAL']));
  expect(rows.every((r) => ['UI', 'API', 'DATABASE', 'REGRESSION', 'FUNCTIONAL', 'SECURITY'].includes(r.testType))).toBe(true);
});

test('autoSave_whenRunConcurrently_savesEveryBatchCompletelyWithUniqueIds', async () => {
  // Arrange
  const targets = await Promise.all([1, 2, 3, 4].map((n) => createRequirement(`REQ-CC-${n}`, 'A session ends after 15 minutes of inactivity.')));

  // Act
  const responses = await Promise.all(targets.map((id) => engineer.post(`requirements/${id}/ai/generate-test-cases`, { data: { autoSave: true } })));

  // Assert
  expect(responses.map((r) => r.status())).toEqual([200, 200, 200, 200]);
  for (const [index, response] of responses.entries()) {
    const body = await response.json();
    expect(await prisma.testCase.count({ where: { requirementId: targets[index] } })).toBe(body.drafts.length);
  }
});

// ---------- Generation ----------

test('generate_byDefault_returnsLabelledTemplateDraftsAndStoresNothing', async () => {
  // Arrange
  const id = await createRequirement('REQ-GEN', 'A user name has at most 20 characters.');
  await prisma.acceptanceCriteria.create({ data: { requirementId: id, description: 'A user name has at least 3 characters.' } });

  // Act
  const res = await engineer.post(`requirements/${id}/ai/generate-test-cases`, { data: {} });

  // Assert
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body).toMatchObject({ requirementId: id, reqId: 'REQ-GEN', source: 'TEMPLATE', model: null, warning: null, savedTestCases: [] });
  const boundaries = (body.drafts as Draft[]).filter((draft) => draft.technique === 'BOUNDARY');
  expect(boundaries.map((draft) => draft.steps.map((step) => step.action.match(/\d+/)?.[0]))).toEqual([
    ['2', '3', '4'],
    ['19', '20', '21'],
  ]);
  expect(await prisma.testCase.count({ where: { requirementId: id } })).toBe(0);
});

test('generate_withInvalidInput_returns400', async () => {
  const wrongType = await engineer.post(`requirements/${requirementId}/ai/generate-test-cases`, { data: { autoSave: 'yes' } });
  const missingId = await engineer.post('ai/generate-test-cases', { data: {} });
  const objectId = await engineer.post('ai/generate-test-cases', { data: { requirementId: { not: '' } } });
  expect([wrongType.status(), missingId.status(), objectId.status()]).toEqual([400, 400, 400]);
  expect((await missingId.json()).details).toEqual({ requirementId: ['requirementId is required'] });
});

// ---------- Saving reviewed drafts ----------

test('saveDrafts_withEditedSelection_storesItWithTagsAndOneAuditEntry', async () => {
  // Arrange
  const id = await createRequirement('REQ-SAVE', 'An order can be cancelled.');
  const { drafts } = (await (await engineer.post(`requirements/${id}/ai/generate-test-cases`, { data: {} })).json()) as { drafts: Draft[] };
  const edited = { ...drafts[0], title: 'Cancel an open order', testType: 'API' };

  // Act
  const res = await engineer.post(`requirements/${id}/ai/test-cases`, { data: { source: 'TEMPLATE', drafts: [edited] } });

  // Assert
  expect(res.status()).toBe(201);
  const [saved] = (await res.json()) as SavedCase[];
  expect(saved).toMatchObject({ title: 'Cancel an open order', testType: 'API', automationStatus: 'MANUAL', requirementId: id, tags: ['template-generated', 'equivalence-partitioning'] });
  expect(saved.steps.map((step) => step.stepNumber)).toEqual([1, 2]);
  const audit = await prisma.auditLog.findMany({ where: { action: 'test_case.drafts_saved', entityId: id } });
  expect(audit).toHaveLength(1);
  expect(audit[0]).toMatchObject({ entityType: 'Requirement', projectId, details: { source: 'TEMPLATE', testCases: [{ id: saved.id, tcId: saved.tcId }] } });
});

test('generate_afterSavingADraft_flagsItAsPossibleDuplicate', async () => {
  // Arrange
  const id = await createRequirement('REQ-DUP', 'Invoices are exported as a spreadsheet.');
  const generate = async () => (await (await engineer.post(`requirements/${id}/ai/generate-test-cases`, { data: {} })).json()).drafts as Draft[];
  const [first, second] = await generate();
  expect(first.possibleDuplicate).toBeNull();
  const [saved] = await (await engineer.post(`requirements/${id}/ai/test-cases`, { data: { source: 'TEMPLATE', drafts: [first] } })).json();

  // Act
  const again = await generate();

  // Assert
  expect(again[0].possibleDuplicate).toMatchObject({ tcId: saved.tcId, similarity: 1 });
  expect(again[1].title).toBe(second.title);
  expect(again[1].possibleDuplicate).toBeNull();
});

test('saveDrafts_withOneInvalidDraft_returns400AndStoresNothing', async () => {
  const valid = { title: 'Valid', technique: 'NEGATIVE', priority: 'LOW', testType: 'UI', steps: [{ action: 'a', expectedResult: 'b' }] };
  const before = await prisma.testCase.count({ where: { projectId } });
  const bodies = [
    { source: 'TEMPLATE', drafts: [] },
    { source: 'TEMPLATE', drafts: [valid, { ...valid, title: ' ' }] },
    { source: 'TEMPLATE', drafts: [{ ...valid, testType: 'MANUAL' }] },
    { source: 'GUESS', drafts: [valid] },
  ];
  for (const data of bodies) {
    expect((await engineer.post(`requirements/${requirementId}/ai/test-cases`, { data })).status()).toBe(400);
  }
  expect(await prisma.testCase.count({ where: { projectId } })).toBe(before);
});

// ---------- Coverage and status ----------

test('coverageSuggestions_withUntestedAndTestedRequirements_reportsTheRealGaps', async () => {
  // Arrange
  const happyId = await createRequirement('REQ-COV', 'The list shows at most 50 rows.');
  await prisma.testCase.create({ data: { tcId: 'TC-COV', title: 'Show the list', priority: 'LOW', testType: 'UI', automationStatus: 'MANUAL', projectId, requirementId: happyId } });
  const untestedId = await createRequirement('REQ-NONE', 'The page shows a footer.');

  // Act
  const res = await viewer.get(`projects/${projectId}/ai/coverage-suggestions`);

  // Assert
  expect(res.status()).toBe(200);
  const { totals, requirements } = await res.json();
  const find = (id: string) => requirements.find((r: { id: string }) => r.id === id);
  expect(find(untestedId)).toMatchObject({ gap: 'NO_TESTS', testCaseCount: 0 });
  expect(find(happyId)).toMatchObject({ gap: 'HAPPY_PATH_ONLY', testCaseCount: 1, suggestedTechniques: ['BOUNDARY', 'NEGATIVE'] });
  expect(find(requirementId).gap).toBeNull();
  expect(totals.requirements).toBe(requirements.length);
});

test('aiStatus_withoutProvider_reportsNotConfiguredAndNoOtherFields', async () => {
  const res = await viewer.get('ai/status');
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ configured: false, provider: null, model: null });
});

// ---------- RBAC, tenancy, rate limit ----------

test('writeEndpoints_asViewer_return403AndAnonymous401', async () => {
  const urls = [`requirements/${requirementId}/ai/generate-test-cases`, 'ai/generate-test-cases', `requirements/${requirementId}/ai/test-cases`];
  for (const url of urls) {
    expect((await viewer.post(url, { data: { requirementId } })).status()).toBe(403);
    expect((await anon.post(url, { data: { requirementId } })).status()).toBe(401);
  }
  expect((await anon.get('ai/status')).status()).toBe(401);
});

test('allEndpoints_fromAnotherOrganization_return404', async () => {
  const drafts = [{ title: 'X', technique: 'NEGATIVE', priority: 'LOW', testType: 'UI', steps: [{ action: 'a', expectedResult: 'b' }] }];
  expect((await other.post(`requirements/${requirementId}/ai/generate-test-cases`, { data: {} })).status()).toBe(404);
  expect((await other.post(`requirements/${requirementId}/ai/test-cases`, { data: { source: 'TEMPLATE', drafts } })).status()).toBe(404);
  expect((await other.get(`projects/${projectId}/ai/coverage-suggestions`)).status()).toBe(404);
});

test('generate_aboveTheOrganizationLimit_returns429WithoutAffectingOtherOrganizations', async () => {
  // Arrange: unknown IDs count too, so the budget can be used up without real work.
  const url = 'requirements/unknown/ai/generate-test-cases';
  const first = await other.post(url, { data: {} });
  const remaining = Number(/remaining=(\d+)/.exec(first.headers()['ratelimit'] ?? '')?.[1]);
  expect(remaining).toBeGreaterThan(0);
  for (let i = 0; i < remaining; i++) expect((await other.post(url, { data: {} })).status()).toBe(404);

  // Act
  const blocked = await other.post(url, { data: {} });

  // Assert
  expect(blocked.status()).toBe(429);
  expect((await blocked.json()).error).toMatch(/too many generation requests/i);
  expect((await engineer.post(`requirements/${requirementId}/ai/generate-test-cases`, { data: {} })).status()).toBe(200);
});
