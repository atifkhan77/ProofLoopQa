import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext, type Page } from '@playwright/test';
import { prisma } from '@proofloop/prisma';

/** Regression Intelligence UI: suite review, stability, comparison and the cycle runner. */

const API = `${API_ORIGIN}/api/`;
const TOKEN_KEY = 'proofloop-auth-token';
const runId = Date.now();
const ORG = `E2E RegressionUi ${runId}`;
const DAY = 86_400_000;

let api: APIRequestContext;
let token: string;
let userId: string;
let projectId: string;
let caseIds: string[];

async function newCycle(name: string, statuses: string[], daysAgo = 0) {
  const created = await (await api.post(`projects/${projectId}/test-cycles`, { data: { name, testCaseIds: caseIds.slice(0, statuses.length) } })).json();
  const { executions } = await (await api.get(`test-cycles/${created.id}`)).json();
  for (const [index, status] of statuses.entries()) {
    if (status === 'PENDING') continue;
    expect((await api.patch(`test-executions/${executions[index].id}`, { data: { status } })).status()).toBe(200);
  }
  if (daysAgo) await prisma.testExecution.updateMany({ where: { testCycleId: created.id }, data: { executedAt: new Date(Date.now() - daysAgo * DAY) } });
  return { ...created, executions } as { id: string; cycleId: string; executions: Array<{ id: string }> };
}

const list = (page: Page) => page.getByRole('region', { name: 'Test cases in this cycle' });

test.beforeAll(async () => {
  const anon = await request.newContext({ baseURL: API });
  const registration = await anon.post('auth/register', {
    data: { email: `e2e-regressionui-${runId}@example.com`, password: 'Passw0rd!', firstName: 'Rea', lastName: 'Lead', organizationName: ORG },
  });
  const body = await registration.json();
  token = body.token;
  userId = body.user.id;
  await anon.dispose();
  api = await request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
  projectId = (await (await api.post('projects', { data: { name: `Regression ${runId}` } })).json()).id;
  const module = await prisma.module.create({ data: { name: 'Payments', projectId } });
  const requirement = await prisma.requirement.create({
    data: {
      reqId: 'REQ-1', title: 'Card payments', description: 'd', priority: 'HIGH', businessCriticality: 'HIGH', projectId, moduleId: module.id,
      risks: { create: { title: 'Outage', description: 'd', probability: 5, impact: 5, riskScore: 25, level: 'CRITICAL' } },
    },
  });
  const testCase = (tcId: string, title: string, requirementId?: string) =>
    prisma.testCase.create({ data: { tcId, title, priority: 'MEDIUM', testType: 'UI', automationStatus: 'MANUAL', projectId, requirementId } });
  caseIds = [
    (await testCase('TC-001', 'Pay by card', requirement.id)).id,
    (await testCase('TC-002', 'Print receipt')).id,
    (await testCase('TC-003', 'Change language')).id,
  ];
});

test.afterAll(async () => {
  await api?.dispose();
  await prisma.organization.deleteMany({ where: { name: ORG } });
  await prisma.$disconnect();
});

test.beforeEach(async ({ page }) => {
  await page.goto('/login');
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [TOKEN_KEY, token] as const);
});

test('suite_proposedAndReviewed_createsCycleFromTickedTestCases', async ({ page }) => {
  await page.goto(`/projects/${projectId}/regression`);
  await page.getByLabel('Budget (maximum number of test cases)').fill('0');
  await page.getByRole('button', { name: 'Propose suite' }).click();
  await expect(page.getByRole('alert')).toContainText('Budget must be a whole number');

  await page.getByLabel('Budget (maximum number of test cases)').fill('2');
  await page.getByText('What changed?').click();
  await page.getByRole('checkbox', { name: 'Payments', exact: true }).check();
  await page.getByRole('button', { name: 'Propose suite' }).click();

  const suite = page.getByRole('region', { name: 'Proposed suite' });
  await expect(suite.getByRole('status')).toHaveText('2 of 3 test cases selected. This selection covers 1 of 1 high-risk requirement.');
  await expect(suite).toContainText('3 test cases have never been run and are not counted as passing.');
  await suite.getByRole('button', { name: /^Why TC-001 scores/ }).click();
  await expect(suite.getByText('Highest current risk of REQ-1: 25 of 25')).toBeVisible();
  await expect(suite.getByText('Module Payments is marked as changed')).toBeVisible();

  await suite.getByRole('checkbox', { name: 'Use TC-001' }).uncheck();
  await expect(suite.getByRole('status')).toContainText('covers 0 of 1');
  await suite.getByRole('checkbox', { name: 'Use TC-001' }).check();
  await suite.getByRole('checkbox', { name: 'Use TC-002' }).uncheck();

  await suite.getByRole('button', { name: 'Create cycle from 1 test cases' }).click();
  const dialog = page.getByRole('dialog', { name: 'New Test Execution Cycle' });
  await expect(dialog.getByText('1 of 3 selected')).toBeVisible();
  await dialog.getByLabel(/cycle name/i).fill('Reviewed suite');
  await dialog.getByRole('button', { name: 'Create Test Cycle' }).click();

  await expect(page.getByRole('heading', { name: 'Reviewed suite' })).toBeVisible();
  await expect(list(page).getByRole('listitem')).toHaveCount(1);
  await expect(list(page)).toContainText('TC-001');
});

test('runner_bulkCompleteReopenRerunAndDelete_followTheWorkflow', async ({ page }) => {
  const cycle = await newCycle('Workflow cycle', ['PENDING', 'PENDING', 'PENDING']);
  await page.goto(`/test-cycles/${cycle.id}`);
  const status = page.getByLabel('Cycle Status:');
  await expect(status.getByRole('option')).toHaveText(['Planned', 'In Progress', 'Aborted']);
  await expect(page.getByText('No results yet')).toBeVisible();

  await list(page).getByRole('checkbox', { name: 'Select TC-001' }).check();
  await list(page).getByRole('checkbox', { name: 'Select TC-002' }).check();
  await list(page).getByLabel('Result for the selected test cases').selectOption('FAILED');
  await list(page).getByRole('button', { name: 'Apply to 2' }).click();
  await expect(page.getByRole('img', { name: 'Results: 0 passed, 2 failed, 0 blocked, 0 skipped, 1 pending' })).toBeVisible();

  await status.selectOption('COMPLETED');
  const confirm = page.getByRole('alertdialog', { name: `Complete ${cycle.cycleId}?` });
  await expect(confirm).toContainText('1 of 3 test cases have no result');
  await confirm.getByRole('button', { name: 'Complete cycle' }).click();
  await expect(page.getByText('Results are locked because this cycle is finished.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mark as Passed' })).toHaveCount(0);
  await status.selectOption('IN_PROGRESS');
  await expect(page.getByRole('button', { name: 'Mark as Passed' })).toBeVisible();

  await page.getByRole('button', { name: 'Re-run failed (2)' }).click();
  await expect(page.getByRole('heading', { name: 'Workflow cycle (re-run)' })).toBeVisible();
  await expect(list(page).getByRole('listitem')).toHaveCount(2);

  await page.getByRole('button', { name: 'Remove from cycle' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
  await expect(list(page).getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: 'Add test cases' }).click();
  const add = page.getByRole('dialog', { name: /^Add test cases to/ });
  await add.getByRole('checkbox', { name: /TC-003/ }).check();
  await add.getByRole('button', { name: 'Add 1 to cycle' }).click();
  await expect(list(page).getByRole('listitem')).toHaveCount(2);

  await page.getByRole('button', { name: 'Delete cycle' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: 'Test Execution Cycles' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Workflow cycle (re-run)' })).toHaveCount(0);
});

test('runner_resultChangedByColleague_showsConflictAndKeepsNotes', async ({ page }) => {
  const cycle = await newCycle('Shared cycle', ['PENDING']);
  await page.goto(`/test-cycles/${cycle.id}`);
  await page.getByLabel(/Execution Notes/).fill('Seen on build 42');
  await api.patch(`test-executions/${cycle.executions[0].id}`, { data: { status: 'BLOCKED' } });

  await page.getByRole('button', { name: 'Mark as Passed' }).click();

  await expect(page.getByRole('alert')).toContainText('Someone else changed the result of TC-001');
  await expect(page.getByRole('img', { name: /1 blocked/ })).toBeVisible();
  await expect(page.getByLabel(/Execution Notes/)).toHaveValue('Seen on build 42');
  await page.getByRole('button', { name: 'Mark as Passed' }).click();
  await expect(page.getByRole('img', { name: /1 passed/ })).toBeVisible();
});

test('compareAndStability_afterARegression_showItAndSayWhatIsUnmeasured', async ({ page }) => {
  const base = await newCycle('Baseline', ['PASSED', 'FAILED', 'PASSED'], 2);
  const target = await newCycle('Candidate', ['FAILED', 'PASSED', 'PASSED'], 1);
  // Only these two cycles count for this test.
  await prisma.testCycle.deleteMany({ where: { projectId, id: { notIn: [base.id, target.id] } } });

  await page.goto(`/test-cycles/${target.id}`);
  await page.getByRole('link', { name: 'Compare' }).click();
  await expect(page.getByLabel('Baseline')).toHaveValue(base.id);
  await expect(page.getByLabel('Compared cycle')).toHaveValue(target.id);
  await expect(page.getByRole('list', { name: 'Newly failing' })).toContainText('Pay by card');
  await expect(page.getByRole('list', { name: 'Fixed' })).toContainText('Print receipt');

  await page.getByRole('button', { name: 'Stability' }).click();
  const regressions = page.getByRole('table', { name: 'Regressions' });
  await expect(regressions.locator('tbody tr')).toHaveCount(1);
  await expect(regressions).toContainText('Pay by card');
  await expect(page.getByText('Not enough data: a test case needs at least 5 results.')).toBeVisible();
});

test('viewer_seesAnalysisWithoutWriteActions_onANarrowScreen', async ({ page }) => {
  const { id } = await newCycle('Viewed cycle', ['PASSED', 'FAILED']);
  await prisma.user.update({ where: { id: userId }, data: { role: 'VIEWER' } });
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

    await page.goto(`/projects/${projectId}/regression`);
    await page.getByRole('button', { name: 'Propose suite' }).click();
    await expect(page.getByRole('table', { name: 'Proposed test cases' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Create cycle/ })).toHaveCount(0);
    expect(await fits()).toBe(true);
    await page.screenshot({ path: test.info().outputPath('suite-390.png'), fullPage: true });

    await page.goto(`/test-cycles/${id}`);
    await expect(page.getByRole('heading', { name: 'Record Test Execution Result' })).toBeVisible();
    for (const name of [/Mark as/, /Clone/, /Delete cycle/, /Remove from cycle/, /Log Defect/]) {
      await expect(page.getByRole('button', { name })).toHaveCount(0);
    }
    expect(await fits()).toBe(true);
  } finally {
    await prisma.user.update({ where: { id: userId }, data: { role: 'ADMIN' } });
  }
});

/** For the visual check of the report; also proves that both themes render the breakdown. */
test('pages_bothThemes_renderWithoutConsoleErrors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { id } = await newCycle('Shown cycle', ['PASSED', 'FAILED', 'BLOCKED']);
  for (const theme of ['light', 'dark'] as const) {
    await page.goto(`/projects/${projectId}/regression`);
    await page.getByRole('button', { name: 'Propose suite' }).click();
    await page.getByRole('button', { name: /^Why TC-001/ }).click();
    await page.evaluate((isDark) => document.documentElement.classList.toggle('dark', isDark), theme === 'dark');
    await expect(page.getByText('Requirement risk')).toBeVisible();
    await page.getByRole('table', { name: 'Proposed test cases' }).screenshot({ path: test.info().outputPath(`suite-${theme}.png`), animations: 'disabled' });
    await page.goto(`/test-cycles/${id}`);
    await expect(page.getByRole('img', { name: /^Results:/ })).toBeVisible();
    await page.evaluate((isDark) => document.documentElement.classList.toggle('dark', isDark), theme === 'dark');
    await page.screenshot({ path: test.info().outputPath(`cycle-${theme}.png`), fullPage: true });
  }
  expect(errors).toEqual([]);
});
