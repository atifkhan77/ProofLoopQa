import { API_ORIGIN } from './helpers/env';
import { readFile } from 'node:fs/promises';
import { test, expect, request, type APIRequestContext, type Page } from '@playwright/test';
import { prisma } from '@proofloop/prisma';

/**
 * Module 2 Requirement Intelligence UI: criteria in form and detail, workflow buttons, quality
 * findings, filters and paging, delete dialogs, module actions, coverage gaps, CSV download.
 */

const API = `${API_ORIGIN}/api/`;
const TOKEN_KEY = 'proofloop-auth-token';
const runId = Date.now();
const ORG = `E2E ReqLifeUi ${runId}`;

test.describe.configure({ mode: 'serial' });

let api: APIRequestContext;
let token: string;
let userId: string;
let projectId: string;
let moduleId: string;

async function created(url: string, data: object) {
  const res = await api.post(url, { data });
  expect(res.status(), await res.text()).toBe(201);
  return res.json();
}
const requirement = (reqId: string, title: string, extra: object = {}) => ({
  reqId, title, description: 'It should be fast.', priority: 'HIGH', businessCriticality: 'HIGH', ...extra,
});

test.beforeAll(async () => {
  const anon = await request.newContext({ baseURL: API });
  const reg = await (await anon.post('auth/register', {
    data: { email: `e2e-reqlifeui-${runId}@example.com`, password: 'Passw0rd!', firstName: 'R', lastName: 'U', organizationName: ORG },
  })).json();
  token = reg.token;
  userId = reg.user.id;
  await anon.dispose();
  api = await request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
  projectId = (await created('projects', { name: 'Shop' })).id;
  // Named like an Object.prototype property: grouping by a plain object crashed on it.
  moduleId = (await created(`projects/${projectId}/modules`, { name: 'constructor' })).id;
});

test.afterAll(async () => {
  await api?.dispose();
  await prisma.organization.deleteMany({ where: { name: ORG } });
  await prisma.$disconnect();
});

test.beforeEach(async ({ page }) => {
  await page.goto('/login');
  await page.evaluate(([k, t]) => localStorage.setItem(k, t), [TOKEN_KEY, token] as const);
});

const openModule = (page: Page) => page.goto(`/modules/${moduleId}/requirements`);
const row = (page: Page, reqId: string) => page.getByRole('row').filter({ has: page.getByRole('cell', { name: reqId, exact: true }) });

test('form_createWithCriteria_blankOneIsRejectedThenSaved', async ({ page }) => {
  await openModule(page);
  await page.getByRole('button', { name: 'New Requirement' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create New Requirement' });
  await dialog.getByLabel('Requirement ID').fill('REQ-1');
  await dialog.getByLabel('Title').fill('Fast search');
  await dialog.getByLabel('Detailed Description').fill('It should be fast.');
  await dialog.getByRole('button', { name: 'Add criterion' }).click();
  await dialog.getByRole('button', { name: 'Create Requirement' }).click();
  await expect(dialog.getByText('Enter the criterion or remove it')).toBeVisible();
  await dialog.getByLabel('Acceptance criterion 1').fill('Results appear within 2 seconds');
  await dialog.getByRole('button', { name: 'Create Requirement' }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, 'REQ-1')).toContainText('Draft');
});

test('detail_workflowAndCriteria_editOfApprovedReturnsToDraft', async ({ page }) => {
  await openModule(page);
  await page.getByRole('button', { name: 'Fast search' }).click();
  const detail = page.getByRole('dialog', { name: 'REQ-1: Fast search' });
  await expect(detail.getByText('Results appear within 2 seconds')).toBeVisible();

  await detail.getByRole('button', { name: 'Submit for Review' }).click();
  await detail.getByRole('button', { name: 'Approve' }).click();
  await expect(detail.getByText('Approved', { exact: true })).toBeVisible();

  await detail.getByLabel('New acceptance criterion').fill('Works offline');
  await detail.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(detail.getByText('Acceptance Criteria (2)')).toBeVisible();
  await expect(detail.getByText('Draft', { exact: true })).toBeVisible();

  await detail.getByRole('button', { name: 'Edit criterion 2' }).click();
  await detail.getByRole('textbox', { name: 'Edit criterion 2' }).fill('Works without a network');
  await detail.getByRole('button', { name: 'Save' }).click();
  await expect(detail.getByText('Works without a network')).toBeVisible();

  await detail.getByRole('button', { name: 'Remove criterion 2' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
  await expect(detail.getByText('Acceptance Criteria (1)')).toBeVisible();
});

test('detail_quality_isExplainedAndLabelledRuleBased_andImprovesAfterEdit', async ({ page }) => {
  await openModule(page);
  await page.getByRole('button', { name: 'Fast search' }).click();
  const detail = page.getByRole('dialog', { name: 'REQ-1: Fast search' });
  await expect(detail.getByText('No AI is involved', { exact: false })).toBeVisible();
  const findings = detail.getByRole('list', { name: 'Quality findings' });
  await expect(findings).toContainText('Too short');
  await expect(findings).toContainText('Unmeasurable term');

  await detail.getByRole('button', { name: 'Edit', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Edit Requirement: REQ-1' });
  await expect(form.getByLabel('Requirement ID')).toHaveAttribute('readonly', '');
  await form.getByLabel('Title').fill('Product search');
  await form.getByLabel('Detailed Description').fill('The system shall list matching products within 2 seconds after the customer submits a search.');
  await form.getByRole('button', { name: 'Save Changes' }).click();

  await expect(page.getByRole('dialog', { name: 'REQ-1: Product search' }).getByText('No rule was triggered.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(row(page, 'REQ-1')).toContainText('Product search');
});

test('list_filtersAndPaging_runOnTheServer', async ({ page }) => {
  for (let i = 10; i < 36; i++) await created(`modules/${moduleId}/requirements`, requirement(`BULK-${i}`, `Bulk item ${i}`, { priority: 'LOW' }));
  await openModule(page);
  const pager = page.getByRole('navigation', { name: 'Requirement pages' });
  await expect(pager).toContainText('1-25 of 27');
  await pager.getByRole('button', { name: 'Next' }).click();
  await expect(row(page, 'REQ-1')).toBeVisible();
  await expect(pager).toContainText('26-27 of 27');

  await page.getByLabel('Search requirements').fill('item 35');
  await expect(row(page, 'BULK-35')).toBeVisible();
  await expect(page.getByRole('row')).toHaveCount(2); // header + match
  await page.getByLabel('Filter by priority').selectOption('HIGH');
  await expect(page.getByText('No matching requirements')).toBeVisible();
  await prisma.requirement.deleteMany({ where: { moduleId, reqId: { startsWith: 'BULK-' } } });
});

test('intelligencePage_showsScoresAndOpensDetail', async ({ page }) => {
  await created(`modules/${moduleId}/requirements`, requirement('REQ-2', 'Vague one'));
  await page.goto('/requirements');
  await expect(page.getByRole('heading', { name: 'Requirement Quality' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Most frequent findings' })).toContainText('Missing acceptance criteria: 1 of 2');
  await expect(row(page, 'REQ-2').getByRole('cell', { name: '47', exact: true })).toBeVisible();
  await page.getByLabel('Filter by status').selectOption('APPROVED');
  await expect(page.getByText('No requirements match your filter.')).toBeVisible();
  await page.getByLabel('Filter by status').selectOption('');
  await page.getByRole('button', { name: 'Vague one' }).click();
  await expect(page.getByRole('dialog', { name: 'REQ-2: Vague one' })).toBeVisible();
});

test('traceability_gapsAndExport', async ({ page }) => {
  await created(`projects/${projectId}/test-cases`, { tcId: 'TC-SOLO', title: 'Standalone', priority: 'LOW', testType: 'UI', automationStatus: 'MANUAL' });
  await page.goto(`/projects/${projectId}/traceability`);
  await expect(page.getByRole('cell', { name: 'Module: constructor' })).toBeVisible();

  await page.getByRole('button', { name: 'Coverage Gaps' }).click();
  await expect(page.getByRole('region', { name: 'Requirements without test cases (2)' })).toContainText('REQ-2');
  await expect(page.getByRole('region', { name: 'Test cases without a requirement (1)' })).toContainText('Not run');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('traceability-shop.csv');
  expect(await readFile(await file.path(), 'utf8')).toContain('TC-SOLO');
});

test('layout_phoneWidth_pageDoesNotScrollSideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const url of [`/modules/${moduleId}/requirements`, '/requirements', `/projects/${projectId}/traceability`]) {
    await page.goto(url);
    await expect(row(page, 'REQ-2').or(page.getByRole('row').filter({ hasText: 'REQ-2' })).first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, url).toBeLessThanOrEqual(0);
  }
});

test('delete_requirement_dialogNamesTheConsequences', async ({ page }) => {
  await openModule(page);
  await page.getByRole('button', { name: 'Vague one' }).click();
  await page.getByRole('dialog', { name: 'REQ-2: Vague one' }).getByRole('button', { name: 'Delete' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete REQ-2' });
  await expect(confirm).toContainText('0 risk(s) and 0 acceptance criteria');
  await expect(confirm).toContainText('no longer linked to a requirement');
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(row(page, 'REQ-2')).toHaveCount(0);
  // The page behind the closed dialogs is usable again.
  await page.getByRole('button', { name: 'New Requirement' }).click();
  await expect(page.getByRole('dialog', { name: 'Create New Requirement' })).toBeVisible();
});

test('viewer_seesDetailWithoutActions', async ({ page }) => {
  await prisma.user.update({ where: { id: userId }, data: { role: 'VIEWER' } });
  await openModule(page);
  await page.getByRole('button', { name: 'Product search' }).click();
  const detail = page.getByRole('dialog', { name: 'REQ-1: Product search' });
  await expect(detail.getByText('Quality Analysis')).toBeVisible();
  await expect(detail.getByRole('button')).toHaveText(['']); // only the close icon
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /Module/ })).toHaveCount(0);
  await prisma.user.update({ where: { id: userId }, data: { role: 'ADMIN' } });
});

test('module_renameAndDelete', async ({ page }) => {
  await openModule(page);
  await page.getByRole('button', { name: 'Edit Module' }).click();
  const form = page.getByRole('dialog', { name: 'Edit Module' });
  await expect(form.getByLabel('Module Name')).toHaveValue('constructor');
  await form.getByLabel('Module Name').fill('Search');
  await form.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByRole('heading', { name: 'Search Requirements', level: 1 })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Search Requirements', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Delete Module' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete module' });
  await expect(confirm).toContainText('its 1 requirement(s)');
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${projectId}$`));
  expect(await prisma.module.count({ where: { id: moduleId } })).toBe(0);
});
