import { readFile } from 'node:fs/promises';
import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext, type Page } from '@playwright/test';
import { prisma } from '@proofloop/prisma';

/** Risk Analysis UI: detail, edit, delete, filters, heat map, exposure and export. */

const API = `${API_ORIGIN}/api/`;
const TOKEN_KEY = 'proofloop-auth-token';
const runId = Date.now();
const ORG = `E2E RiskAnalysisUi ${runId}`;

test.describe.configure({ mode: 'serial' });

let api: APIRequestContext;
let token: string;
let userId: string;
let projectId: string;

const table = (page: Page) => page.getByRole('table', { name: 'Risks', exact: true });
const bodyRows = (page: Page) => table(page).locator('tbody tr');
const openRisk = async (page: Page, title: string) => {
  await table(page).getByRole('button', { name: title }).click();
  return page.getByRole('dialog', { name: title });
};

test.beforeAll(async () => {
  const anon = await request.newContext({ baseURL: API });
  const registration = await anon.post('auth/register', {
    data: { email: `e2e-riskanalysis-${runId}@example.com`, password: 'Passw0rd!', firstName: 'Ria', lastName: 'Lead', organizationName: ORG },
  });
  const body = await registration.json();
  token = body.token;
  userId = body.user.id;
  await anon.dispose();
  api = await request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });

  projectId = (await (await api.post('projects', { data: { name: `Risk analysis ${runId}` } })).json()).id;
  const moduleId = (await (await api.post(`projects/${projectId}/modules`, { data: { name: 'Payments' } })).json()).id;
  const requirement = async (reqId: string, title: string) =>
    (
      await (
        await api.post(`modules/${moduleId}/requirements`, {
          data: { reqId, title, description: 'd', priority: 'HIGH', businessCriticality: 'HIGH' },
        })
      ).json()
    ).id as string;
  const cards = await requirement('REQ-1', 'Card payments');
  const refunds = await requirement('REQ-2', 'Refunds');
  for (const [requirementId, title, probability, impact] of [
    [cards, 'Gateway outage', 5, 5],
    [cards, 'Duplicate charge', 5, 5],
    [refunds, 'Slow refunds', 3, 4],
    [refunds, 'Minor typo', 1, 2],
  ] as const) {
    const res = await api.post(`requirements/${requirementId}/risks`, { data: { title, description: `${title} text`, probability, impact } });
    expect(res.status()).toBe(201);
  }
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

test('heatMapCell_clicked_filtersRegisterToItsRisks', async ({ page }) => {
  await page.goto(`/projects/${projectId}/risks`);
  await page.getByRole('button', { name: 'Analysis' }).click();
  await page.getByRole('button', { name: 'Probability 5, impact 5, Critical: 2 risks. Show in register' }).click();

  await expect(bodyRows(page)).toHaveCount(2);
  await expect(page.getByText('Showing: Probability 5, Impact 5')).toBeVisible();
  await expect(page.getByLabel('Status')).toHaveValue('OPEN,MITIGATED,ACCEPTED');

  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(bodyRows(page)).toHaveCount(4);
});

test('register_searchLevelAndSort_updateRowsAndSurviveReload', async ({ page }) => {
  await page.goto(`/projects/${projectId}/risks`);
  await page.getByRole('searchbox', { name: 'Search' }).fill('refunds');
  await page.keyboard.press('Enter');
  await expect(bodyRows(page)).toHaveCount(2);

  await table(page).getByRole('button', { name: 'Score' }).click();
  await expect(table(page).getByRole('columnheader', { name: 'Score' })).toHaveAttribute('aria-sort', 'ascending');
  await expect(bodyRows(page).first()).toContainText('Minor typo');

  await page.reload();
  await expect(page.getByRole('searchbox', { name: 'Search' })).toHaveValue('refunds');
  await expect(bodyRows(page).first()).toContainText('Minor typo');

  await page.getByLabel('Level').selectOption('CRITICAL');
  await expect(page.getByText('No risks match these filters')).toBeVisible();
});

test('riskDialog_mitigateWithoutResidual_showsRuleThenSavesAndRecordsHistory', async ({ page }) => {
  await page.goto(`/projects/${projectId}/risks`);
  const dialog = await openRisk(page, 'Gateway outage');
  await dialog.getByRole('button', { name: 'Edit' }).click();
  await dialog.getByLabel('Status').selectOption('MITIGATED');
  await dialog.getByLabel('Mitigation Strategy').fill('Second provider');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('A mitigated risk needs a residual probability and impact');

  await dialog.getByLabel('Residual probability (1-5)').fill('1');
  await dialog.getByLabel('Residual impact (1-5)').fill('5');
  await dialog.getByRole('button', { name: 'Save changes' }).click();

  const history = dialog.getByRole('list', { name: 'Change history' });
  await expect(history.getByRole('listitem').first()).toContainText('Status changed by Ria Lead');
  await expect(history).toContainText('status: OPEN → MITIGATED');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(bodyRows(page).filter({ hasText: 'Gateway outage' })).toContainText('Mitigated');
});

test('analysis_afterMitigation_showsTotalsExposureAndUntestedRisks', async ({ page }) => {
  await page.goto(`/projects/${projectId}/risks?view=analysis`);

  await expect(page.getByText('31% lower than inherent')).toBeVisible(); // 64 -> 44
  const exposure = page.getByRole('table', { name: 'Requirements by risk exposure' }).locator('tbody tr');
  await expect(exposure).toHaveCount(2);
  await expect(exposure.first()).toContainText('REQ-1: Card payments');
  await expect(exposure.first()).toContainText('26');
  await expect(exposure.first()).toContainText('No test case');
  await expect(page.getByRole('heading', { name: 'Risks without a test case (4)' })).toBeVisible();
  await expect(page.getByText('No linked test case failed in its latest run.')).toBeVisible();

  await exposure.last().getByRole('button', { name: 'REQ-2: Refunds' }).click();
  await expect(page.getByText('Showing: Requirement REQ-2')).toBeVisible();
  await expect(bodyRows(page)).toHaveCount(2);
});

test('analysis_onPhone_hasNoHorizontalPageScroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/projects/${projectId}/risks?view=analysis`);
  await expect(page.getByRole('heading', { name: 'Heat map' })).toBeVisible();

  // The content area scrolls inside <main>, not on the document.
  const overflow = await page.getByRole('main').evaluate((main) => main.scrollWidth - main.clientWidth);

  expect(overflow).toBeLessThanOrEqual(0);
});

test('exportCsv_filteredRegister_downloadsMatchingRows', async ({ page }) => {
  await page.goto(`/projects/${projectId}/risks?level=LOW`);
  await expect(bodyRows(page)).toHaveCount(1);
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const download = await downloading;

  expect(download.suggestedFilename()).toBe('risk-register.csv');
  const csv = await readFile(await download.path(), 'utf8');
  expect(csv).toContain('Minor typo');
  expect(csv).not.toContain('Gateway outage');
});

test('deleteRisk_confirmed_removesRow', async ({ page }) => {
  await page.goto(`/projects/${projectId}/risks`);
  const dialog = await openRisk(page, 'Minor typo');
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog', { name: 'Delete this risk?' }).getByRole('button', { name: 'Delete risk' }).click();

  await expect(bodyRows(page)).toHaveCount(3);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Minor typo')).toHaveCount(0);
});

test('riskDialog_byRole_hidesActionsTheRoleCannotUse', async ({ page }) => {
  await prisma.user.update({ where: { id: userId }, data: { role: 'QA_ENGINEER' } });
  await page.goto(`/projects/${projectId}/risks`);
  const engineerDialog = await openRisk(page, 'Slow refunds');
  await engineerDialog.getByRole('button', { name: 'Edit' }).click();
  await expect(engineerDialog.getByLabel('Status').locator('option')).toHaveText(['Open', 'Mitigated', 'Closed']);

  await prisma.user.update({ where: { id: userId }, data: { role: 'VIEWER' } });
  await page.goto(`/projects/${projectId}/risks`);
  const viewerDialog = await openRisk(page, 'Slow refunds');
  await expect(viewerDialog.getByText('Slow refunds text')).toBeVisible();
  await expect(viewerDialog.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await expect(viewerDialog.getByRole('button', { name: 'Delete' })).toHaveCount(0);
});
