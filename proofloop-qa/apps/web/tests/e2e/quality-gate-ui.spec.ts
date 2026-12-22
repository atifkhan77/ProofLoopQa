import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext, type Page } from '@playwright/test';
import { prisma } from '@proofloop/prisma';

/** Release Quality Gate UI: no-data state, thresholds, saved evaluations, comparison, CI example. */

const API = `${API_ORIGIN}/api/`;
const TOKEN_KEY = 'proofloop-auth-token';
const runId = Date.now();
const ORG_PREFIX = `E2E QualityGateUi ${runId}`;

let api: APIRequestContext;
let adminToken: string;
let viewerToken: string;

async function register(tag: string) {
  const anon = await request.newContext({ baseURL: API });
  const res = await anon.post('auth/register', {
    data: { email: `e2e-gateui-${tag}-${runId}@example.com`, password: 'Passw0rd!', firstName: 'Gate', lastName: tag, organizationName: `${ORG_PREFIX} ${tag}` },
  });
  expect(res.status()).toBe(201);
  const { user, token } = await res.json();
  await anon.dispose();
  return { id: user.id as string, organizationId: user.organizationId as string, token: token as string };
}

async function seedProject(name: string): Promise<string> {
  const res = await api.post('projects', { data: { name } });
  expect(res.status()).toBe(201);
  return (await res.json()).id;
}

async function seedResult(projectId: string, status: string) {
  const cycle = await prisma.testCycle.create({ data: { cycleId: 'CYC-1', name: 'Regression', projectId } });
  const testCase = await prisma.testCase.create({
    data: { tcId: 'TC-1', title: 'Checkout', priority: 'HIGH', testType: 'UI', automationStatus: 'MANUAL', projectId },
  });
  return prisma.testExecution.create({ data: { status, testCycleId: cycle.id, testCaseId: testCase.id, executedAt: new Date() } });
}

async function openGate(page: Page, projectId: string, token = adminToken) {
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [TOKEN_KEY, token] as const);
  await page.goto(`/projects/${projectId}/releases`);
  await expect(page.getByRole('heading', { name: 'Release Quality Gate' })).toBeVisible();
}

async function saveEvaluation(page: Page, releaseName: string) {
  await page.getByRole('button', { name: 'Save Evaluation' }).click();
  const dialog = page.getByRole('dialog', { name: 'Save Evaluation' });
  await dialog.getByLabel('Release name (optional)').fill(releaseName);
  await dialog.getByRole('button', { name: 'Evaluate and Save' }).click();
  await expect(dialog).toBeHidden();
}

const criterion = (page: Page, name: string) => page.getByRole('listitem', { name, exact: true });

test.beforeAll(async () => {
  const admin = await register('admin');
  adminToken = admin.token;
  api = await request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${adminToken}` } });
  const viewer = await register('viewer');
  viewerToken = viewer.token;
  await prisma.user.update({ where: { id: viewer.id }, data: { role: 'VIEWER', organizationId: admin.organizationId } });
});

test.afterAll(async () => {
  await api?.dispose();
  await prisma.organization.deleteMany({ where: { name: { startsWith: ORG_PREFIX } } });
  await prisma.$disconnect();
});

test('gatePage_emptyProject_showsNoDataAndWarningInsteadOf100Percent', async ({ page }) => {
  const projectId = await seedProject('Empty');

  await openGate(page, projectId);

  const verdict = page.getByRole('region', { name: 'Verdict' });
  await expect(verdict).toContainText('RELEASE READY: GO');
  await expect(verdict).toContainText('nothing has been tested');
  await expect(verdict.getByText('No data')).toHaveCount(2);
  await expect(page.getByRole('region', { name: 'Warnings' })).toContainText('No evidence');
  await expect(page.getByText('100%', { exact: true })).toHaveCount(0);
  await expect(criterion(page, 'Pass Rate')).toContainText('Not enforced');
  await expect(page.getByText('No saved evaluations yet')).toBeVisible();
});

test('configDialog_minimumPassRate_blocksReleaseWithoutData', async ({ page }) => {
  const projectId = await seedProject('Configure');
  await openGate(page, projectId);

  await page.getByRole('button', { name: 'Configure Gate' }).click();
  const dialog = page.getByRole('dialog', { name: 'Configure Release Quality Gate' });
  await dialog.getByLabel('Minimum Pass Rate (%)').fill('95');
  await dialog.getByRole('button', { name: 'Save Configuration' }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByRole('region', { name: 'Verdict' })).toContainText('RELEASE BLOCKED: NO-GO');
  await expect(page.getByRole('region', { name: 'Blocking conditions' })).toContainText('at least 95%');
  await expect(criterion(page, 'Pass Rate')).toContainText('Minimum: 95%');
  await expect(criterion(page, 'Pass Rate')).toContainText('Failed');
});

test('saveEvaluation_twoReleases_listsHistoryAndShowsComparison', async ({ page }) => {
  const projectId = await seedProject('History');
  const execution = await seedResult(projectId, 'PASSED');
  await openGate(page, projectId);
  await saveEvaluation(page, '1.0.0');
  await prisma.testExecution.update({ where: { id: execution.id }, data: { status: 'FAILED' } });

  await saveEvaluation(page, '1.1.0');

  const rows = page.getByRole('table', { name: 'Saved evaluations' }).locator('tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('1.1.0');
  await expect(rows.first()).toContainText('Gate admin');
  await rows.first().getByRole('button', { name: '1.1.0' }).click();
  const detail = page.getByRole('dialog', { name: '1.1.0' });
  await expect(detail).toContainText('Compared with 1.0.0');
  await expect(detail.getByRole('list', { name: 'Metric changes' })).toContainText('Pass rate: 100% → 0%');
  await expect(detail).toContainText('CYC-1 Regression (0/1 passed)');
  await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();
});

test('saveEvaluation_slackNotConfigured_savesAndReportsDelivery', async ({ page }) => {
  const projectId = await seedProject('Slack');
  await openGate(page, projectId);

  await page.getByRole('button', { name: 'Save Evaluation' }).click();
  await page.getByLabel('Post the verdict to Slack').check();
  await page.getByRole('button', { name: 'Evaluate and Save' }).click();

  await expect(page.getByText(/was saved, but Slack was not notified: Slack is not configured/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Unnamed evaluation' })).toBeVisible();
});

test('gatePage_viewer_canReevaluateButNotConfigureOrSave', async ({ page }) => {
  const projectId = await seedProject('Viewer');
  await openGate(page, projectId, viewerToken);

  // Re-evaluate used to post to Slack, which the API refuses for viewers.
  const response = page.waitForResponse((res) => res.url().includes('/quality-gate/evaluate'));
  await page.getByRole('button', { name: 'Re-evaluate' }).click();

  expect((await response).status()).toBe(200);
  await expect(page.getByRole('region', { name: 'Verdict' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Configure Gate' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save Evaluation' })).toHaveCount(0);
});

test('ciExample_copied_containsVerdictUrlAndSecretReference', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const projectId = await seedProject('CI');
  await openGate(page, projectId);

  await page.getByRole('button', { name: 'Copy GitHub Actions example' }).click();

  await expect(page.getByText('Copied')).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain(`${API}projects/${projectId}/quality-gate/verdict`);
  expect(copied).toContain('${{ secrets.PROOFLOOP_TOKEN }}');
});

test('gatePage_mobileWidth_hasNoHorizontalPageScroll', async ({ page }) => {
  const projectId = await seedProject('Mobile');
  await seedResult(projectId, 'PASSED');
  expect((await api.post(`projects/${projectId}/quality-gate/evaluations`, { data: { releaseName: 'x'.repeat(100) } })).status()).toBe(201);
  await page.setViewportSize({ width: 390, height: 844 });

  await openGate(page, projectId);

  await expect(page.getByRole('table', { name: 'Saved evaluations' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);
});
