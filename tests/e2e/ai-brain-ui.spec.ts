import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext, type Page } from '@playwright/test';
import { prisma } from '@proofloop/prisma';

/** Module 7 AI QA Brain page: select, generate, review, edit, save; duplicates; VIEWER; AI labelling. */

const API = `${API_ORIGIN}/api/`;
const TOKEN_KEY = 'proofloop-auth-token';
const runId = Date.now();
const ORG_PREFIX = `E2E AiBrainUi ${runId}`;

test.describe.configure({ mode: 'serial' });

let anon: APIRequestContext;
let admin: APIRequestContext;
let adminToken: string;
let viewerToken: string;
let projectId: string;
let requirementId: string;

async function register(tag: string) {
  const res = await anon.post('auth/register', {
    data: { email: `e2e-aibrainui-${tag}-${runId}@example.com`, password: 'Passw0rd!', firstName: 'A', lastName: tag, organizationName: `${ORG_PREFIX} ${tag}` },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { token: string; user: { id: string; organizationId: string } };
}

async function openPage(page: Page, token: string) {
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [TOKEN_KEY, token] as const);
  await page.goto(`/projects/${projectId}/ai-brain`);
  await expect(page.getByLabel('Requirement', { exact: true })).toHaveValue(requirementId);
}

const generateButton = (page: Page) => page.getByRole('button', { name: 'Synthesize Test Cases' });

test.beforeAll(async () => {
  anon = await request.newContext({ baseURL: API });
  const a = await register('admin');
  adminToken = a.token;
  admin = await request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${a.token}` } });
  const v = await register('viewer');
  await prisma.user.update({ where: { id: v.user.id }, data: { role: 'VIEWER', organizationId: a.user.organizationId } });
  viewerToken = v.token;

  projectId = (await (await admin.post('projects', { data: { name: 'AI Brain UI' } })).json()).id;
  const moduleId = (await (await admin.post(`projects/${projectId}/modules`, { data: { name: 'Profile' } })).json()).id;
  const res = await admin.post(`modules/${moduleId}/requirements`, {
    data: { reqId: 'REQ-UI-1', title: 'Display name', description: 'The display name has at most 20 characters.', priority: 'HIGH', businessCriticality: 'HIGH' },
  });
  requirementId = (await res.json()).id;
});

test.afterAll(async () => {
  await Promise.all([anon, admin].map((c) => c?.dispose()));
  await prisma.organization.deleteMany({ where: { name: { startsWith: ORG_PREFIX } } });
  await prisma.$disconnect();
});

test('reviewFlow_withEditedAndDeselectedDrafts_savesOnlyTheSelection', async ({ page }) => {
  // Arrange
  await openPage(page, adminToken);
  await expect(page.getByText(/no ai provider is configured/i)).toBeVisible();
  await expect(page.getByRole('list', { name: 'Requirements with test gaps' }).getByText('No tests')).toBeVisible();

  // Act: generate three drafts (valid, boundary, negative); nothing is stored yet.
  await generateButton(page).click();
  const review = page.getByRole('region', { name: 'Drafts for REQ-UI-1' });
  await expect(review.getByText('Template', { exact: true })).toBeVisible();
  await expect(review.getByText('3 of 3 selected')).toBeVisible();
  expect(await prisma.testCase.count({ where: { projectId } })).toBe(0);

  const boundary = review.getByRole('listitem', { name: 'Draft 2' });
  await expect(boundary.getByText('Boundary', { exact: true })).toBeVisible();
  await review.getByRole('checkbox', { name: 'Save draft 3' }).uncheck();
  await boundary.getByLabel('Title').fill('');
  await expect(boundary.getByRole('alert')).toHaveText('Enter a title.');
  await expect(review.getByRole('button', { name: 'Save selected drafts' })).toBeDisabled();
  await boundary.getByLabel('Title').fill('Name length limits');
  await boundary.getByRole('button', { name: 'Remove step 3' }).click();
  await review.getByRole('button', { name: 'Save selected drafts' }).click();

  // Assert
  await expect(page.getByText(/Saved 2 test cases: TC-001, TC-002/)).toBeVisible();
  await expect(review).toBeHidden();
  const rows = await prisma.testCase.findMany({ where: { projectId }, include: { steps: true }, orderBy: { tcId: 'asc' } });
  expect(rows.map((row) => row.requirementId)).toEqual([requirementId, requirementId]);
  expect(rows[1]).toMatchObject({ title: 'Name length limits' });
  expect(rows[1].steps).toHaveLength(2);
  await expect(page.getByText('Every requirement has a test beyond the happy path.')).toBeVisible();
});

test('regenerate_withUnsavedDrafts_flagsDuplicatesAndAsksBeforeDiscarding', async ({ page }) => {
  // Arrange
  await openPage(page, adminToken);
  await generateButton(page).click();

  // Assert: the draft saved by the previous test is flagged and not preselected.
  const first = page.getByRole('listitem', { name: 'Draft 1' });
  await expect(first.getByText(/possible duplicate of/i)).toBeVisible();
  await expect(first.getByRole('link', { name: 'TC-001' })).toBeVisible();
  await expect(first.getByRole('checkbox')).not.toBeChecked();

  // Act + Assert: cancelling keeps the edits, confirming replaces them.
  await first.getByLabel('Title').fill('My edit');
  await generateButton(page).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(first.getByLabel('Title')).toHaveValue('My edit');
  await generateButton(page).click();
  await page.getByRole('button', { name: 'Discard and generate' }).click();
  await expect(first.getByLabel('Title')).toHaveValue(/^Valid case/);
});

test('page_asViewer_showsCoverageButCannotGenerate', async ({ page }) => {
  await openPage(page, viewerToken);
  await expect(page.getByRole('heading', { name: 'Coverage suggestions' })).toBeVisible();
  await expect(generateButton(page)).toBeDisabled();
  await expect(page.getByText(/your role can view coverage/i)).toBeVisible();
});

test('aiResult_andFailedGeneration_areLabelledAndReported', async ({ page }) => {
  // Arrange: the stack has no provider, so the API answer is replaced at the network boundary.
  const draft = {
    title: 'Model draft', description: '', preconditions: '', technique: 'NEGATIVE', priority: 'LOW', testType: 'UI',
    steps: [{ stepNumber: 1, action: 'a', expectedResult: 'b' }], possibleDuplicate: null,
  };
  const answers = [
    { status: 429, json: { error: 'Too many generation requests for your organization.' } },
    { status: 200, json: { requirementId, reqId: 'REQ-UI-1', title: 'Display name', source: 'AI', model: 'test-model', warning: null, savedTestCases: [], drafts: [draft] } },
  ];
  await page.route('**/ai/generate-test-cases', (route) => {
    // Only the answers are faked: preflight requests still go to the API.
    if (route.request().method() !== 'POST') return route.fallback();
    return route.fulfill({ ...answers.shift()!, headers: { 'access-control-allow-origin': '*' } });
  });
  await openPage(page, adminToken);

  // Act + Assert
  await generateButton(page).click();
  await expect(page.getByRole('alert')).toHaveText(/too many generation requests/i);
  await generateButton(page).click();
  await expect(page.getByText('AI generated (test-model)')).toBeVisible();
  await expect(page.getByText(/written by a language model/i)).toBeVisible();
});

test('page_at390px_hasNoHorizontalOverflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPage(page, adminToken);
  await generateButton(page).click();
  await expect(page.getByRole('listitem', { name: 'Draft 1' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
