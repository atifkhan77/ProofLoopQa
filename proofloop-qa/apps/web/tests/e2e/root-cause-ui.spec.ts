import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext, type Page } from '@playwright/test';
import { prisma, type Prisma } from '@proofloop/prisma';

/** Root Cause Analyzer UI: evidence, unknown and empty states, comparison, defect from a failure pattern. */

const API = `${API_ORIGIN}/api/`;
const TOKEN_KEY = 'proofloop-auth-token';
const runId = Date.now();
const ORG = `E2E RootCauseUi ${runId}`;
const REFUSED = 'Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:5173/login';

let api: APIRequestContext;
let token: string;
let adminId: string;

test.beforeAll(async () => {
  const anon = await request.newContext({ baseURL: API });
  const res = await anon.post('auth/register', {
    data: { email: `e2e-rootcauseui-${runId}@example.com`, password: 'Passw0rd!', firstName: 'Ada', lastName: 'Lovelace', organizationName: ORG },
  });
  expect(res.status()).toBe(201);
  const body = await res.json();
  token = body.token;
  adminId = body.user.id;
  await anon.dispose();
  api = await request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
});

test.afterAll(async () => {
  await api?.dispose();
  await prisma.defect.deleteMany({ where: { project: { organization: { name: ORG } } } });
  await prisma.organization.deleteMany({ where: { name: ORG } });
  await prisma.$disconnect();
});

test.beforeEach(async ({ page }) => {
  await prisma.user.update({ where: { id: adminId }, data: { role: 'ADMIN' } });
  await page.goto('/login');
  await page.evaluate(([k, t]) => localStorage.setItem(k, t), [TOKEN_KEY, token] as const);
});

async function newSuite() {
  const projectId: string = (await (await api.post('projects', { data: { name: 'Root cause UI' } })).json()).id;
  const suite = await prisma.automationProject.create({ data: { name: 'Web suite', projectId } });
  return { projectId, suiteId: suite.id };
}

const result = (title: string, status: string, error?: string) => ({ title, file: 'login.spec.ts', project: 'chromium', status, durationMs: 5, ...(error ? { error } : {}) });
const newRun = (suiteId: string, n: number, data: Partial<Prisma.AutomationExecutionUncheckedCreateInput> = {}) =>
  prisma.automationExecution.create({
    data: { runId: `RUN-00${n}`, status: 'FAILED', trigger: 'MANUAL', automationProjectId: suiteId, createdAt: new Date(Date.UTC(2026, 0, n)), ...data },
  });
const view = (page: Page, name: string) => page.getByRole('group', { name: 'View' }).getByRole('button', { name }).click();
const overflowOf = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('failedRun_analysed_showsCategoryEvidenceAndComparison', async ({ page }) => {
  const { projectId, suiteId } = await newSuite();
  await newRun(suiteId, 1, { status: 'PASSED', results: [result('Login works', 'passed')] });
  await newRun(suiteId, 2, { failedCount: 1, results: [result('Login works', 'failed', REFUSED)] });
  await page.goto(`/projects/${projectId}/root-cause`);
  await view(page, 'Failed runs');

  await page.getByRole('button', { name: /RUN-002/ }).click();
  const report = page.getByRole('region', { name: 'Analysis' });
  await expect(report.getByText('Not analysed yet.')).toBeVisible();
  await expect(report.getByLabel('Refine with AI')).toHaveCount(0); // no provider configured
  await report.getByRole('button', { name: 'Analyse' }).click();

  await expect(report.getByTestId('analysis-category')).toHaveText('Navigation or network');
  await expect(report.getByTestId('analysis-confidence')).toHaveText('High confidence');
  await expect(report.getByTestId('analysis-source')).toHaveText('Rule-based');
  await expect(report.getByRole('region', { name: 'Evidence' })).toContainText('net::ERR_CONNECTION_REFUSED');
  await expect(report.getByRole('region', { name: 'Since the last passing run' })).toContainText('was passed');
  await expect(page.getByRole('button', { name: /RUN-002/ })).toContainText('Analysed');
});

test('defect_withoutTechnicalDetail_isShownAsUnknown', async ({ page }) => {
  const { projectId } = await newSuite();
  await api.post(`projects/${projectId}/defects`, { data: { title: 'Logo is ugly', description: 'Please change it', severity: 'LOW' } });
  await page.goto(`/projects/${projectId}/root-cause`);

  await page.getByRole('button', { name: /Logo is ugly/ }).click();
  const report = page.getByRole('region', { name: 'Analysis' });
  await report.getByRole('button', { name: 'Analyse' }).click();

  await expect(report.getByTestId('analysis-category')).toHaveText('Unknown');
  await expect(report.getByTestId('analysis-confidence')).toHaveText('Low confidence');
  await expect(report.getByRole('region', { name: 'Missing information' })).toContainText('no error message');
});

test('failurePattern_reportedAfterReview_createsAPrefilledDefect', async ({ page }) => {
  const { projectId, suiteId } = await newSuite();
  await newRun(suiteId, 1, { results: [result('Login works', 'failed', REFUSED)] });
  await newRun(suiteId, 2, { results: [result('Login works', 'failed', REFUSED)] });
  await page.goto(`/projects/${projectId}/root-cause`);
  await view(page, 'Failure patterns');

  const cluster = page.getByTestId('failure-cluster');
  await expect(cluster).toHaveCount(1);
  await expect(cluster).toContainText('2 failures in 2 runs');
  await expect(cluster).toContainText('Consistent');
  await cluster.getByRole('button', { name: 'Report defect' }).click();
  const dialog = page.getByRole('dialog', { name: 'Report New Defect' });
  await expect(dialog.getByLabel('Title')).toHaveValue('Navigation or network: Login works');
  expect(await prisma.defect.count({ where: { projectId } })).toBe(0); // nothing is created before the review
  await dialog.getByLabel('Title').fill('Login page is down');
  await dialog.getByRole('button', { name: 'Create Defect' }).click();

  await expect(page.getByRole('link', { name: 'BUG-001' })).toBeVisible();
  const defect = await prisma.defect.findFirstOrThrow({ where: { projectId } });
  expect(defect.title).toBe('Login page is down');
  expect(defect.description).toContain('net::ERR_CONNECTION_REFUSED');
});

test('failurePattern_openRun_showsThatRun', async ({ page }) => {
  const { projectId, suiteId } = await newSuite();
  await newRun(suiteId, 1, { results: [result('Login works', 'failed', REFUSED)] });
  await page.goto(`/projects/${projectId}/root-cause`);
  await view(page, 'Failure patterns');

  await page.getByRole('button', { name: 'Open RUN-001 of Web suite' }).click();

  await expect(page.getByRole('heading', { name: 'RUN-001 of Web suite' })).toBeVisible();
});

test('viewer_readsStoredResultsButCannotAnalyseOrReport', async ({ page }) => {
  const { projectId, suiteId } = await newSuite();
  const run = await newRun(suiteId, 1, { results: [result('Login works', 'failed', REFUSED)] });
  await newRun(suiteId, 2);
  expect((await api.post(`automation/executions/${run.id}/root-cause`)).status()).toBe(200);
  await prisma.user.update({ where: { id: adminId }, data: { role: 'VIEWER' } });
  await page.goto(`/projects/${projectId}/root-cause`);
  await view(page, 'Failed runs');

  await page.getByRole('button', { name: /RUN-001/ }).click();
  await expect(page.getByTestId('analysis-category')).toHaveText('Navigation or network');
  await expect(page.getByRole('button', { name: /^Analyse/ })).toHaveCount(0);
  await page.getByRole('button', { name: /RUN-002/ }).click();
  await expect(page.getByText('Your role can read analyses but not create them.')).toBeVisible();
  await view(page, 'Failure patterns');
  await expect(page.getByTestId('failure-cluster').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Report defect' })).toHaveCount(0);
});

test('emptyProject_showsEmptyStates', async ({ page }) => {
  const { projectId } = await newSuite();
  await page.goto(`/projects/${projectId}/root-cause`);

  await expect(page.getByText('No defects recorded in this project.')).toBeVisible();
  await view(page, 'Failed runs');
  await expect(page.getByText('No failed automation runs in this project.')).toBeVisible();
  await view(page, 'Failure patterns');
  await expect(page.getByText('No finished automation runs in this project yet.')).toBeVisible();
});

test('phoneWidth_longErrors_causeNoHorizontalScrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { projectId, suiteId } = await newSuite();
  const longError = `${REFUSED}?${'x'.repeat(200)}`;
  const run = await newRun(suiteId, 1, { results: [result(`Login ${'y'.repeat(120)}`, 'failed', longError)] });
  await api.post(`automation/executions/${run.id}/root-cause`);
  await page.goto(`/projects/${projectId}/root-cause`);
  await view(page, 'Failed runs');
  await page.getByRole('button', { name: /RUN-001/ }).click();
  await expect(page.getByTestId('analysis-category')).toBeVisible();
  expect(await overflowOf(page)).toBe(0);

  await view(page, 'Failure patterns');
  await expect(page.getByTestId('failure-cluster')).toBeVisible();
  expect(await overflowOf(page)).toBe(0);
});
