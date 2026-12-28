import { readFile } from 'node:fs/promises';
import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext, type Page } from '@playwright/test';
import { prisma } from '@proofloop/prisma';

/** Defect Intelligence UI: detail panel, comments, history, filters in the URL, duplicates, conflicts, trends, export. */

const API = `${API_ORIGIN}/api/`;
const TOKEN_KEY = 'proofloop-auth-token';
const runId = Date.now();
const ORG = `E2E DefFlowUi ${runId}`;

let api: APIRequestContext;
let token: string;
let adminId: string;

test.beforeAll(async () => {
  const anon = await request.newContext({ baseURL: API });
  const res = await anon.post('auth/register', {
    data: { email: `e2e-defflowui-${runId}@example.com`, password: 'Passw0rd!', firstName: 'Ada', lastName: 'Lovelace', organizationName: ORG },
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
  // Defects first: Defect.reporter is onDelete: Restrict (ISSUE-LOG DEF-02).
  await prisma.defect.deleteMany({ where: { project: { organization: { name: ORG } } } });
  await prisma.organization.deleteMany({ where: { name: ORG } });
  await prisma.$disconnect();
});

test.beforeEach(async ({ page }) => {
  await prisma.user.update({ where: { id: adminId }, data: { role: 'ADMIN' } });
  await page.goto('/login');
  await page.evaluate(([k, t]) => localStorage.setItem(k, t), [TOKEN_KEY, token] as const);
});

async function newProject(): Promise<string> {
  return (await (await api.post('projects', { data: { name: 'Flow UI' } })).json()).id;
}

async function newDefect(projectId: string, over: Record<string, unknown> = {}): Promise<{ id: string; bugId: string }> {
  const res = await api.post(`projects/${projectId}/defects`, { data: { title: 'Login fails', description: 'Rejected', severity: 'HIGH', ...over } });
  expect(res.status()).toBe(201);
  return res.json();
}

const dataRows = (page: Page) => page.getByRole('row').filter({ hasNot: page.getByRole('columnheader') });
const overflowOf = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('detailPanel_statusActions_moveDefectAndRecordHistory', async ({ page }) => {
  const projectId = await newProject();
  const defect = await newDefect(projectId);
  await page.goto(`/projects/${projectId}/defects`);

  await page.getByRole('button', { name: 'BUG-001', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'BUG-001: Login fails' });
  await expect(page).toHaveURL(new RegExp(`defect=${defect.id}`));
  await expect(panel.getByRole('button', { name: 'Send to review' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Start progress' }).click();
  await expect(panel.getByTestId('defect-status')).toHaveText('In Progress');
  await panel.getByRole('button', { name: 'Close defect' }).click();
  await panel.getByRole('button', { name: 'Reopen' }).click();

  await expect(panel.getByTestId('defect-status')).toHaveText('Open');
  const history = panel.getByRole('region', { name: 'History' });
  await expect(history.getByText('reopened the defect')).toBeVisible();
  await expect(history.getByText('reported the defect')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/defects$`));
  await expect(page.getByRole('button', { name: 'BUG-001', exact: true })).toBeFocused();
});

test('detailPanel_comments_canBeAddedEditedAndDeleted', async ({ page }) => {
  const projectId = await newProject();
  const defect = await newDefect(projectId);
  await page.goto(`/projects/${projectId}/defects?defect=${defect.id}`);
  const comments = page.getByRole('region', { name: /^Comments/ });
  await expect(comments.getByText('No comments yet.')).toBeVisible();

  await comments.getByLabel('Add a comment').fill('Seen on Safari');
  await comments.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(comments.getByRole('listitem')).toContainText('Seen on Safari');
  await expect(comments.getByLabel('Add a comment')).toHaveValue('');

  await comments.getByRole('button', { name: 'Edit comment' }).click();
  await comments.getByLabel('Edit your comment').fill('Seen on Firefox');
  await comments.getByRole('button', { name: 'Save' }).click();
  await expect(comments.getByRole('listitem')).toContainText('Seen on Firefox');

  await comments.getByRole('button', { name: 'Delete comment' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(comments.getByText('No comments yet.')).toBeVisible();
});

test('detailPanel_editAndDelete_updateThePanelAndTheList', async ({ page }) => {
  const projectId = await newProject();
  const defect = await newDefect(projectId);
  await page.goto(`/projects/${projectId}/defects?defect=${defect.id}`);

  await page.getByRole('dialog').getByRole('button', { name: 'Edit', exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Edit Defect: BUG-001' });
  await edit.getByLabel('Title').fill('Login broken');
  await edit.getByRole('button', { name: 'Update Defect' }).click();
  const panel = page.getByRole('dialog', { name: 'BUG-001: Login broken' });
  await expect(panel).toBeVisible();

  await panel.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('alertdialog', { name: 'Delete BUG-001' }).getByRole('button', { name: 'Delete' }).click();

  await expect(panel).toBeHidden();
  await expect(page.getByText('No defects have been reported for this project.')).toBeVisible();
});

test('detailPanel_defectOfAnotherProject_isNotShown', async ({ page }) => {
  const defect = await newDefect(await newProject());
  await page.goto(`/projects/${await newProject()}/defects?defect=${defect.id}`);
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('Defect not found in this project');
});

test('editModal_changedMeanwhile_reportsConflictAndLoadsLatest', async ({ page }) => {
  const projectId = await newProject();
  const defect = await newDefect(projectId, { assigneeId: adminId });
  await page.goto(`/projects/${projectId}/defects`);
  await page.getByRole('button', { name: 'Edit BUG-001' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit Defect: BUG-001' });
  await expect(edit.getByLabel('Assignee (Optional)')).toHaveValue(adminId); // shown although members load later
  await expect(edit.getByLabel('Status').getByRole('option')).toHaveText(['Open', 'In Progress', 'Closed']);
  await api.patch(`defects/${defect.id}`, { data: { title: 'Changed by a colleague' } });

  await edit.getByLabel('Title').fill('My title');
  await edit.getByRole('button', { name: 'Update Defect' }).click();
  await expect(edit.getByRole('alert')).toContainText('changed by someone else');
  await edit.getByRole('button', { name: /load the latest version/ }).click();
  await expect(edit.getByLabel('Title')).toHaveValue('Changed by a colleague');
  await edit.getByLabel('Title').fill('Merged title');
  await edit.getByRole('button', { name: 'Update Defect' }).click();

  await expect(edit).toBeHidden();
  await expect(dataRows(page).first()).toContainText('Merged title');
});

test('createModal_similarTitle_showsHintAndStillCreatesWithAssignedId', async ({ page }) => {
  const projectId = await newProject();
  await newDefect(projectId, { title: 'Login button does nothing' });
  await page.goto(`/projects/${projectId}/defects`);
  await page.getByRole('button', { name: 'Report Bug' }).click();
  const dialog = page.getByRole('dialog', { name: 'Report New Defect' });

  await dialog.getByLabel('Title').fill('Login button does not work');
  await dialog.getByLabel('Description').fill('Rejected');
  await expect(dialog.getByRole('status')).toContainText('Possible duplicates');
  await expect(dialog.getByRole('link', { name: 'BUG-001' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Create Defect' }).click();

  await expect(dialog).toBeHidden();
  await expect(dataRows(page).first()).toContainText('BUG-002');
});

test('list_filterAndSort_areKeptInTheUrl', async ({ page }) => {
  const projectId = await newProject();
  await newDefect(projectId, { bugId: 'LOW-1', severity: 'LOW' });
  await newDefect(projectId, { bugId: 'CRIT-1', severity: 'CRITICAL' });
  await newDefect(projectId, { bugId: 'DONE-1', status: 'CLOSED' });
  await page.goto(`/projects/${projectId}/defects`);
  await expect(dataRows(page)).toHaveCount(3);

  await page.getByLabel('Filter by status').selectOption('OPEN');
  await expect(dataRows(page)).toHaveCount(2);
  await page.getByRole('button', { name: 'Severity' }).click();
  await expect(dataRows(page).first()).toContainText('CRIT-1');
  await page.reload();
  await expect(page.getByLabel('Filter by status')).toHaveValue('OPEN');
  await expect(page.getByRole('columnheader', { name: 'Severity' })).toHaveAttribute('aria-sort', 'ascending');
  await expect(dataRows(page)).toHaveCount(2);

  await page.goBack();
  await expect(dataRows(page).first()).toContainText('CRIT-1'); // newest first again
  await expect(page.getByRole('columnheader', { name: 'Severity' })).toHaveAttribute('aria-sort', 'none');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(dataRows(page)).toHaveCount(3);
});

test('list_moreThanOnePage_pagesThroughTheUrl', async ({ page }) => {
  const projectId = await newProject();
  await prisma.defect.createMany({
    data: Array.from({ length: 51 }, (_, i) => ({ bugId: `P-${i}`, title: 't', description: 'd', severity: 'LOW', status: 'OPEN', projectId, reporterId: adminId })),
  });
  await page.goto(`/projects/${projectId}/defects`);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Showing 51–51 of 51')).toBeVisible();
  await expect(page).toHaveURL(/page=2/);

  await page.goto(`/projects/${projectId}/defects?page=9`); // outdated link: last page
  await expect(page.getByText('Showing 51–51 of 51')).toBeVisible();
});

test('list_twoFiltersInOneTick_keepsBoth', async ({ page }) => {
  await page.goto(`/projects/${await newProject()}/defects`);

  // Same tick on purpose: the second change must not start from the URL before the first one.
  await page.getByRole('group', { name: 'Defect filters' }).evaluate((bar) => {
    for (const [label, value] of [['Filter by status', 'OPEN'], ['Filter by severity', 'HIGH']]) {
      const select = bar.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });

  await expect(page).toHaveURL(/status=OPEN/);
  await expect(page).toHaveURL(/severity=HIGH/);
});

test('export_filteredList_downloadsMatchingRows', async ({ page }) => {
  const projectId = await newProject();
  await newDefect(projectId, { bugId: 'LOW-1', severity: 'LOW' });
  await newDefect(projectId, { bugId: 'HIGH-1' });
  await page.goto(`/projects/${projectId}/defects?severity=LOW`);

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);

  expect(download.suggestedFilename()).toBe('defects.csv');
  const text = await readFile(await download.path(), 'utf8');
  expect(text).toContain('"LOW-1"');
  expect(text).not.toContain('"HIGH-1"');
});

test('trends_withDefects_showsFiguresChartsAndDrillDown', async ({ page }, testInfo) => {
  const projectId = await newProject();
  await newDefect(projectId, { severity: 'CRITICAL' });
  await newDefect(projectId, { severity: 'LOW' });
  await page.goto(`/projects/${projectId}/defects`);

  await page.getByRole('link', { name: 'Trends' }).click();
  await expect(page.getByRole('term').filter({ hasText: 'Mean time to resolve' }).locator('xpath=following-sibling::dd[1]')).toHaveText('No data');
  await expect(page.getByRole('region', { name: 'Opened and closed per week' }).locator('svg.recharts-surface').first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('trends.png'), fullPage: true });
  await page.getByLabel('Period').selectOption('4');
  await expect(page).toHaveURL(/weeks=4/);

  const severity = page.getByRole('region', { name: 'Active defects by severity' });
  await severity.getByText('Show as table').click();
  await severity.getByRole('link', { name: 'Critical' }).click();
  await expect(dataRows(page)).toHaveCount(1);
  await expect(dataRows(page).first()).toContainText('BUG-001');
});

test('phoneWidth_panelAndTrends_haveNoHorizontalScroll', async ({ page }, testInfo) => {
  const projectId = await newProject();
  const defect = await newDefect(projectId, { title: 'W'.repeat(120) });
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto(`/projects/${projectId}/defects?defect=${defect.id}`);
  await expect(page.getByRole('button', { name: 'Start progress' })).toBeVisible();
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);
  const panelOverflow = await page.getByRole('dialog').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(panelOverflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: testInfo.outputPath('panel-phone.png') });

  await page.goto(`/projects/${projectId}/defects?view=trends`);
  await expect(page.getByRole('region', { name: 'Age of active defects' })).toBeVisible();
  const overflow = await page.getByRole('main').evaluate((m) => m.scrollWidth - m.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('viewer_detailPanel_isReadOnly', async ({ page }) => {
  const projectId = await newProject();
  const defect = await newDefect(projectId);
  await api.post(`defects/${defect.id}/comments`, { data: { body: 'By the author' } });
  await prisma.user.update({ where: { id: adminId }, data: { role: 'VIEWER' } });

  await page.goto(`/projects/${projectId}/defects?defect=${defect.id}`);

  const panel = page.getByRole('dialog');
  await expect(panel.getByText('By the author')).toBeVisible();
  await expect(panel.getByRole('button')).toHaveCount(1); // only "Close details"
  await expect(panel.getByRole('textbox')).toHaveCount(0);
});
