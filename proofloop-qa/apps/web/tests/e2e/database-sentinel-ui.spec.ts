import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext, type Page } from '@playwright/test';
import { prisma } from '@proofloop/prisma';

/** Module 15 Database Sentinel UI: connection, console, schema browser, saved checks, viewer. */

const API = `${API_ORIGIN}/api/`;
const TOKEN_KEY = 'proofloop-auth-token';
const runId = Date.now();
const ORG_PREFIX = `E2E DbSentinelUi ${runId}`;
const TARGET = process.env.DATABASE_URL!.replace('@localhost:', '@127.0.0.1:');
const TABLE = `sentinel_ui_${runId}`;

test.describe.configure({ mode: 'serial' });

let anon: APIRequestContext;
let adminToken: string;
let viewerToken: string;
let projectId: string;

async function register(tag: string) {
  const res = await anon.post('auth/register', {
    data: { email: `e2e-dbsui-${tag}-${runId}@example.com`, password: 'Passw0rd!', firstName: 'Db', lastName: tag, organizationName: `${ORG_PREFIX} ${tag}` },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { token: string; user: { id: string; organizationId: string } };
}

async function open(page: Page, token: string) {
  await page.goto('/login');
  await page.evaluate(([k, t]) => localStorage.setItem(k, t), [TOKEN_KEY, token] as const);
  await page.goto(`/projects/${projectId}/database`);
  await expect(page.getByRole('heading', { name: 'Database Sentinel', level: 1 })).toBeVisible();
}

test.beforeAll(async () => {
  anon = await request.newContext({ baseURL: API });
  const admin = await register('admin');
  adminToken = admin.token;
  const viewer = await register('viewer');
  await prisma.user.update({ where: { id: viewer.user.id }, data: { role: 'VIEWER', organizationId: admin.user.organizationId } });
  viewerToken = viewer.token;

  const api = await request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${adminToken}` } });
  projectId = (await (await api.post('projects', { data: { name: 'Sentinel UI' } })).json()).id;
  expect((await api.post(`projects/${projectId}/environments`, { data: { name: 'QA' } })).status()).toBe(201);
  await api.dispose();
  await prisma.$executeRawUnsafe(`CREATE TABLE "${TABLE}" (id int PRIMARY KEY, email text)`);
  await prisma.$executeRawUnsafe(`INSERT INTO "${TABLE}" VALUES (1, 'a@example.com'), (2, NULL)`);
});

test.afterAll(async () => {
  await anon?.dispose();
  await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "${TABLE}"`);
  await prisma.organization.deleteMany({ where: { name: { startsWith: ORG_PREFIX } } });
  await prisma.$disconnect();
});

test('connection_testThenSave_enablesQueries', async ({ page }) => {
  // Arrange
  await open(page, adminToken);
  await expect(page.getByText('No target database configured')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run Sentinel Query' })).toBeDisabled();

  // Act
  await page.getByRole('button', { name: 'Configure connection' }).click();
  await page.getByLabel('Connection string').fill(TARGET);
  await page.getByRole('button', { name: 'Test connection' }).click();
  await expect(page.getByText(/Connection works: PostgreSQL/)).toBeVisible();
  await page.getByRole('button', { name: 'Save connection' }).click();

  // Assert
  await expect(page.getByText('Target PostgreSQL connection configured')).toBeVisible();
  await page.getByRole('button', { name: 'Run Sentinel Query' }).click();
  await expect(page.getByRole('columnheader', { name: 'sentinel_check' })).toBeVisible();
});

test('console_rejectedQuery_showsTheReason', async ({ page }) => {
  await open(page, adminToken);
  await page.getByLabel('SQL query').fill('SELECT pg_sleep(60)');
  await page.getByRole('button', { name: 'Run Sentinel Query' }).click();
  await expect(page.getByRole('alert')).toContainText('the function pg_sleep() is not allowed');
});

test('schema_queryThisTable_fillsTheConsole', async ({ page }) => {
  // Arrange
  await open(page, adminToken);
  await page.getByRole('tab', { name: 'Schema' }).click();

  // Act
  await page.getByLabel('Find a table or column').fill(TABLE);
  await page.getByText(`public.${TABLE}`).click();
  await page.getByRole('button', { name: 'Query this table' }).click();
  await page.getByRole('button', { name: 'Run Sentinel Query' }).click();

  // Assert
  await expect(page.getByRole('cell', { name: 'a@example.com' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'NULL' })).toBeVisible();
});

test('checks_buildRunEditDelete_fullCycle', async ({ page }) => {
  await open(page, adminToken);
  await page.getByRole('tab', { name: 'Checks' }).click();
  await expect(page.getByText('No checks yet.')).toBeVisible();

  // Act: build a check for the missing e-mail and save it
  await page.getByRole('button', { name: 'Build a check' }).click();
  await page.getByLabel('Look for').selectOption('MISSING_VALUES');
  await page.getByLabel('Table', { exact: true }).selectOption({ label: `public.${TABLE}` });
  await page.getByLabel('Column', { exact: true }).selectOption('email');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel('Query', { exact: true })).toHaveValue(/WHERE "email" IS NULL/);
  await page.getByLabel('Name').fill('E-mail present');
  await page.getByRole('button', { name: 'Save check' }).click();
  const check = page.getByRole('listitem', { name: 'E-mail present' });
  await expect(check.getByText('Not run yet')).toBeVisible();

  // Act + Assert: it finds the NULL
  await check.getByRole('button', { name: 'Run E-mail present' }).click();
  await expect(check.getByText('Failed', { exact: true })).toBeVisible();
  await expect(check.getByText('Expected no rows, found 1 row')).toBeVisible();

  // Act + Assert: expecting one row makes it pass, and the history keeps both runs
  await check.getByRole('button', { name: 'Edit E-mail present' }).click();
  await page.getByLabel('Expectation').selectOption('ROW_COUNT_EQUALS');
  await page.getByLabel('Expected value').fill('1');
  await page.getByRole('button', { name: 'Save check' }).click();
  await expect(check.getByText('Expectation: Number of rows equals 1')).toBeVisible();
  await page.getByRole('button', { name: 'Run all' }).click();
  await expect(page.getByText('1 passed, 0 failed, 0 could not be evaluated.')).toBeVisible();
  await check.getByRole('button', { name: 'Details of E-mail present' }).click();
  await expect(check.getByRole('list', { name: 'Run history' }).getByRole('listitem')).toHaveCount(2);
});

test('viewer_opensPage_seesChecksButNoControls', async ({ page }) => {
  await open(page, viewerToken);
  await expect(page.getByRole('listitem', { name: 'E-mail present' })).toBeVisible();
  await expect(page.getByRole('tab')).toHaveText(['Checks']);
  await expect(page.getByRole('button', { name: /^(Run|Edit|Delete|New check|Replace|Remove|Test)/ })).toHaveCount(0);
});

test('mobileWidth_everyTab_hasNoHorizontalPageScroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, adminToken);
  for (const name of ['Query console', 'Checks', 'Schema']) {
    await page.getByRole('tab', { name }).click();
    await expect(page.getByRole('tabpanel', { name })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBeLessThanOrEqual(0);
  }
});

test('removeConnection_confirmed_keepsChecksButDisablesRuns', async ({ page }) => {
  // Arrange
  await open(page, adminToken);

  // Act
  await page.getByRole('button', { name: 'Remove connection' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();

  // Assert
  await expect(page.getByText('No target database configured')).toBeVisible();
  await page.getByRole('tab', { name: 'Checks' }).click();
  await expect(page.getByRole('button', { name: 'Run E-mail present' })).toBeDisabled();

  // Act + Assert: delete the check
  await page.getByRole('button', { name: 'Delete E-mail present' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('No checks yet.')).toBeVisible();
});
