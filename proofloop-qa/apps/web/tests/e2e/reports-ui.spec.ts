import { readFile } from 'node:fs/promises';
import { API_ORIGIN } from './helpers/env';
import { MARCH, seedReportProject, type ReportSeed } from './helpers/report-seed';
import { test, expect, request, type Page } from '@playwright/test';
import { prisma } from '@proofloop/prisma';

/** Reports UI: figures and their definitions, filters in the URL, export, print view, empty and error states. */

const TOKEN_KEY = 'proofloop-auth-token';
const runId = Date.now();
const ORG = `E2E ReportsUi ${runId}`;

test.use({ timezoneId: 'Asia/Karachi' });

let token: string;
let seed: ReportSeed;
let emptyProjectId: string;

const url = (params: Record<string, string> = MARCH, projectId = seed.projectId) => `/projects/${projectId}/reports?${new URLSearchParams(params)}`;
const tile = (page: Page, name: string) => page.getByRole('group', { name, exact: true });
const section = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const filters = (page: Page) => page.getByRole('group', { name: 'Report filters' });
const meta = (page: Page) => page.getByTestId('report-meta');

test.beforeAll(async () => {
  const anon = await request.newContext({ baseURL: `${API_ORIGIN}/api/` });
  const res = await anon.post('auth/register', {
    data: { email: `e2e-reportsui-${runId}@example.com`, password: 'Passw0rd!', firstName: 'Rae', lastName: 'Lead', organizationName: ORG },
  });
  expect(res.status()).toBe(201);
  const body = await res.json();
  await anon.dispose();
  token = body.token;
  seed = await seedReportProject(body.user.organizationId, body.user.id, `Reports UI ${runId}`);
  emptyProjectId = (await prisma.project.create({ data: { name: `Empty UI ${runId}`, organizationId: body.user.organizationId } })).id;
});

test.afterAll(async () => {
  await prisma.defect.deleteMany({ where: { project: { organization: { name: ORG } } } });
  await prisma.organization.deleteMany({ where: { name: ORG } });
  await prisma.$disconnect();
});

test.beforeEach(async ({ page }) => {
  await page.goto('/login');
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [TOKEN_KEY, token] as const);
});

test('report_march_showsFiguresWithTheirDefinitions', async ({ page }) => {
  await page.goto(url());

  await expect(tile(page, 'Overall Pass Rate')).toContainText('40%');
  await expect(tile(page, 'Overall Pass Rate')).toContainText('2 of 5 test cases passed');
  await expect(tile(page, 'Requirement Coverage')).toContainText('50%');
  await expect(meta(page)).toContainText('31 days, Asia/Karachi');
  await expect(meta(page)).toContainText('Generated');

  await tile(page, 'Overall Pass Rate').getByText('How it is calculated').click();
  await expect(tile(page, 'Overall Pass Rate')).toContainText('The release quality gate applies the same rule');
});

test('charts_haveTheSameFiguresAsATable', async ({ page }) => {
  await page.goto(url());
  const chart = page.getByRole('figure', { name: 'Share of passed results per day' });
  await expect(chart.locator('svg.recharts-surface')).toBeVisible();
  await expect(chart.getByRole('listitem').filter({ hasText: 'Single API requests' })).toBeVisible();

  await chart.getByText('Show as table').click();
  const rows = chart.getByRole('table').locator('tbody tr').filter({ hasText: 'Manual results recorded' });

  await expect(rows).toHaveCount(3); // 10, 11 and 12 March in the browser's zone
  await expect(rows.first()).toContainText('33%');
  await expect(page.getByRole('figure', { name: 'Open defects per module' }).locator('.recharts-bar-rectangle path').first()).toBeVisible();
});

test('moduleFilter_selected_isKeptInTheUrlAndExplainsMissingSources', async ({ page }) => {
  await page.goto(url());
  await filters(page).getByLabel('Module').selectOption({ label: 'Accounts' });

  await expect(page).toHaveURL(new RegExp(`moduleId=${seed.accountsId}`));
  await expect(page).toHaveURL(/tz=Asia%2FKarachi/);
  await expect(meta(page)).toContainText('module Accounts');
  await expect(section(page, 'Test Execution Pass Rates')).toContainText('They cannot be split by module or test cycle');

  await page.reload();
  await expect(tile(page, 'Overall Pass Rate')).toContainText('0 of 1 test cases passed');
  await expect(filters(page).getByLabel('Module')).toHaveValue(seed.accountsId);
});

test('period_customThenPreset_updatesTheReport', async ({ page }) => {
  await page.goto(url());
  await expect(filters(page).getByLabel('Period')).toHaveValue('');
  await filters(page).getByLabel('From').fill('2026-03-12');
  await filters(page).getByLabel('To', { exact: true }).fill('2026-03-12');
  await filters(page).getByRole('button', { name: 'Apply dates' }).click();
  await expect(meta(page)).toContainText('(1 day,');
  await expect(tile(page, 'Overall Pass Rate')).toContainText('1 of 2 test cases passed');

  await filters(page).getByLabel('Period').selectOption({ label: 'Last 7 days' });

  await expect(meta(page)).toContainText('(7 days,');
  await expect(tile(page, 'Overall Pass Rate')).toContainText('No data');
  await expect(section(page, 'Test Execution Pass Rates')).toContainText('No results were recorded in this period.');
});

test('emptyProject_showsNoDataInsteadOfZeroPercent', async ({ page }) => {
  await page.goto(url({}, emptyProjectId));

  for (const name of ['Overall Pass Rate', 'Requirement Coverage', 'Automation Rate']) {
    await expect(tile(page, name)).toContainText('No data');
    await expect(tile(page, name)).not.toContainText('0%');
  }
  await expect(section(page, 'Risk Exposure')).toContainText('No risks are registered.');
});

test('requirementFilter_failing_listsOnlyThose', async ({ page }) => {
  await page.goto(url());
  const coverage = section(page, 'Requirement Coverage Breakdown');
  await coverage.getByRole('button', { name: 'Failing (1)' }).click();

  const rows = coverage.getByRole('table', { name: 'Requirements' }).locator('tbody tr');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('REQ-4');
});

test('exportCsv_clicked_downloadsTheSectionWithTheFilters', async ({ page }) => {
  await page.goto(url({ ...MARCH, moduleId: seed.accountsId }));
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV: Requirement Coverage Breakdown' }).click();

  const download = await downloading;
  const text = await readFile((await download.path())!, 'utf8');
  expect(download.suggestedFilename()).toBe('report-coverage-2026-03-01-2026-03-31.csv');
  expect(text).toContain('"REQ-4"');
  expect(text).not.toContain('"REQ-1"');
});

test('invalidFilters_showTheReasonAndCanBeCleared', async ({ page }) => {
  await page.goto(url({ from: '2024-01-01', to: '2026-01-01', tz: 'Mars/Base' }));
  await expect(page.getByRole('alert')).toContainText('IANA time zone');

  await page.getByRole('button', { name: 'Clear filters' }).click();

  await expect(page).toHaveURL(new RegExp(`/projects/${seed.projectId}/reports$`));
  await expect(meta(page)).toContainText('(30 days,');
});

test('print_darkTheme_isWhitePaperWithoutControlsAndWithDefinitions', async ({ page }) => {
  await page.goto(url());
  await expect(page.locator('svg.recharts-surface').first()).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.classList.add('dark');
    window.dispatchEvent(new Event('beforeprint'));
  });
  await page.emulateMedia({ media: 'print' });

  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
  await expect(filters(page)).toBeHidden();
  await expect(page.getByRole('button', { name: /Export CSV/ }).first()).toBeHidden();
  await expect(meta(page)).toBeVisible();
  await expect(tile(page, 'Overall Pass Rate')).toContainText('The release quality gate applies the same rule');
  await expect(tile(page, 'Overall Pass Rate')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  for (const chart of await page.locator('svg.recharts-surface').all()) expect((await chart.boundingBox())!.width).toBeGreaterThan(300);
  // Everything flows over the pages: no ancestor may cut the report to one screen.
  expect(await page.locator('main').evaluate((element) => getComputedStyle(element).overflowY)).toBe('visible');

  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.emulateMedia({ media: 'screen' });
  await expect(tile(page, 'Overall Pass Rate').locator('details')).not.toHaveAttribute('open', '');
});

test('narrowScreen_390px_pageDoesNotScrollSideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url());
  await expect(tile(page, 'Active Defects')).toContainText('1 critical');

  const overflow = await page.locator('main').evaluate((element) => element.scrollWidth - element.clientWidth);

  expect(overflow).toBeLessThanOrEqual(0);
});
