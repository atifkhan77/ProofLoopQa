import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext, type Page } from '@playwright/test';
import { prisma } from '@proofloop/prisma';

/** Module 5 UI: edit/delete automation projects, history paging and filters, cancelling, script review. */

const API = `${API_ORIGIN}/api/`;
const TOKEN_KEY = 'proofloop-auth-token';
const stamp = Date.now();
const ORG = `E2E AutoLifeUi ${stamp}`;

test.describe.configure({ mode: 'serial' });

let api: APIRequestContext;
let token: string;
let userId: string;
let projectId: string;
let suiteId: string;

test.beforeAll(async () => {
  const anon = await request.newContext({ baseURL: API });
  const res = await anon.post('auth/register', {
    data: { email: `e2e-autolifeui-${stamp}@example.com`, password: 'Passw0rd!', firstName: 'A', lastName: 'L', organizationName: ORG },
  });
  const body = await res.json();
  token = body.token;
  userId = body.user.id;
  await anon.dispose();
  api = await request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
  projectId = (await (await api.post('projects', { data: { name: 'Lifecycle UI' } })).json()).id;
  suiteId = (await (await api.post(`projects/${projectId}/automation`, { data: { name: 'Suite' } })).json()).id;
  await prisma.automationExecution.createMany({
    data: Array.from({ length: 12 }, (_, i) => ({
      runId: `RUN-${String(i + 1).padStart(3, '0')}`,
      status: i === 0 ? 'FAILED' : 'PASSED',
      trigger: 'MANUAL',
      automationProjectId: suiteId,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
    })),
  });
  const testCase = await prisma.testCase.create({
    data: { tcId: 'TC-001', title: 'Login', priority: 'HIGH', testType: 'UI', automationStatus: 'MANUAL', projectId },
  });
  expect((await api.post(`automation/${suiteId}/scripts/generate`, { data: { testCaseId: testCase.id } })).status()).toBe(201);
});

test.afterAll(async () => {
  await api?.dispose();
  await prisma.organization.deleteMany({ where: { name: ORG } });
  await prisma.$disconnect();
});

test.beforeEach(async ({ page }) => {
  await page.goto('/login');
  await page.evaluate(([k, t]) => localStorage.setItem(k, t), [TOKEN_KEY, token] as const);
  await page.goto(`/projects/${projectId}/automation`);
});

const openHistory = async (page: Page, suite: string) => {
  const card = page.getByRole('article', { name: suite });
  await card.getByRole('button', { name: 'View History' }).click();
  return { card, rows: card.getByRole('list', { name: `Run history for ${suite}` }).getByRole('listitem') };
};

test('history_moreThanOnePage_canBePagedAndFiltered', async ({ page }) => {
  const { card, rows } = await openHistory(page, 'Suite');
  await expect(rows).toHaveCount(10);
  await expect(card.getByText('Page 1 of 2 (12 runs)')).toBeVisible();
  await card.getByRole('button', { name: 'Older' }).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.last()).toContainText('RUN-001');

  await card.getByLabel('Filter runs of Suite by status').selectOption('FAILED');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('RUN-001');
  await card.getByLabel('Filter runs of Suite by status').selectOption('CANCELLED');
  await expect(card.getByText('No runs match these filters.')).toBeVisible();
});

test('history_activeRun_updatesItselfAndStopsPollingWhenFinal', async ({ page }) => {
  const run = await prisma.automationExecution.create({ data: { runId: 'RUN-013', status: 'RUNNING', trigger: 'MANUAL', automationProjectId: suiteId, startTime: new Date() } });
  const { card, rows } = await openHistory(page, 'Suite');
  await expect(rows.first()).toContainText('RUNNING');
  await expect(card.getByText('Updating automatically')).toBeVisible();

  await prisma.automationExecution.update({ where: { id: run.id }, data: { status: 'PASSED', passedCount: 3, endTime: new Date() } });
  await expect(rows.first()).toContainText('3 passed', { timeout: 20_000 });
  await expect(card.getByText('Updating automatically')).toHaveCount(0);
});

test('history_stopConfirmed_cancelsTheRun', async ({ page }) => {
  const run = await prisma.automationExecution.create({ data: { runId: 'RUN-014', status: 'PENDING', trigger: 'MANUAL', automationProjectId: suiteId } });
  const { rows } = await openHistory(page, 'Suite');
  await rows.first().getByRole('button', { name: 'Stop RUN-014' }).click();
  await page.getByRole('alertdialog', { name: 'Stop RUN-014?' }).getByRole('button', { name: 'Stop run' }).click();
  await expect(rows.first()).toContainText('CANCELLED');
  await expect(rows.first().getByRole('button', { name: 'Stop RUN-014' })).toHaveCount(0);
  expect((await prisma.automationExecution.findUniqueOrThrow({ where: { id: run.id } })).status).toBe('CANCELLED');
});

test('scripts_editAfterApproval_showsDraftAgainAndAsksBeforeDiscarding', async ({ page }) => {
  await page.getByRole('button', { name: 'Scripts for Suite' }).click();
  const dialog = page.getByRole('dialog', { name: 'Playwright Scripts' });
  const item = dialog.getByRole('list', { name: 'Generated scripts' }).getByRole('listitem');
  await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(item).toContainText('APPROVED');

  await dialog.getByLabel('Script code').fill('// edited');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(item).toContainText('DRAFT');
  await expect(dialog.getByRole('status')).toContainText('needs a new approval');

  await dialog.getByLabel('Script code').fill('// unsaved');
  await page.keyboard.press('Escape');
  const confirm = page.getByRole('alertdialog', { name: 'Discard unsaved changes?' });
  await expect(confirm).toBeVisible();
  await page.keyboard.press('Escape'); // closes only the confirmation
  await expect(confirm).toBeHidden();
  await expect(dialog.getByLabel('Script code')).toHaveValue('// unsaved');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await confirm.getByRole('button', { name: 'Discard' }).click();
  await expect(dialog).toBeHidden();
});

test('run_triggered_keepsTheScriptCountOnTheCard', async ({ page }) => {
  await api.patch(`automation/${suiteId}`, { data: { repository: 'https://github.com/acme/shop' } });
  await page.reload();
  await page.getByRole('button', { name: 'Run Suite' }).click();
  await page.getByRole('dialog', { name: 'Trigger Execution' }).getByRole('button', { name: 'Start Run' }).click();
  const card = page.getByRole('article', { name: 'Suite' });
  await expect(card).toContainText('15 Executions');
  await expect(card.getByRole('button', { name: 'Scripts for Suite' })).toContainText('(1)');
});

test('layout_phoneWidth_hasNoHorizontalScrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await openHistory(page, 'Suite');
  const main = page.getByRole('main');
  expect(await main.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.getByRole('button', { name: 'Scripts for Suite' }).click();
  const code = await page.getByLabel('Script code').boundingBox();
  expect(code!.width).toBeGreaterThan(250);
  expect(code!.x + code!.width).toBeLessThanOrEqual(390);
});

test('project_editedThenDeleted_updatesTheCards', async ({ page }) => {
  await page.getByRole('button', { name: 'Edit Suite' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit Automation Project' });
  await expect(dialog.getByLabel('Name')).toHaveValue('Suite');
  await dialog.getByLabel('Name').fill('Suite renamed');
  await dialog.getByLabel('Branch (Optional)').fill('develop');
  await dialog.getByRole('button', { name: 'Save' }).click();
  const card = page.getByRole('article', { name: 'Suite renamed' });
  await expect(card).toContainText('@develop');
  await expect(card).toContainText('15 Executions');

  await page.getByRole('button', { name: 'Delete Suite renamed' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete Suite renamed?' });
  await expect(confirm).toContainText('15 run(s) and 1 script(s)');
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('No Automation Projects')).toBeVisible();
  expect(await prisma.automationProject.count({ where: { projectId } })).toBe(0);
});

test('viewer_opensTheLab_seesNoWriteActions', async ({ page }) => {
  const id = (await (await api.post(`projects/${projectId}/automation`, { data: { name: 'Read only' } })).json()).id;
  await prisma.automationExecution.create({ data: { runId: 'RUN-001', status: 'PENDING', trigger: 'MANUAL', automationProjectId: id } });
  await prisma.user.update({ where: { id: userId }, data: { role: 'VIEWER' } });
  await page.reload();
  const { rows } = await openHistory(page, 'Read only');
  await expect(rows).toHaveCount(1);
  for (const name of ['Edit Read only', 'Delete Read only', 'Run Read only', 'Stop RUN-001']) {
    await expect(page.getByRole('button', { name })).toHaveCount(0);
  }
});
