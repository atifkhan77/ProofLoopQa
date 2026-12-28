import { readFile } from 'node:fs/promises';
import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type APIRequestContext, type Page } from '@playwright/test';
import { prisma } from '@proofloop/prisma';

/** Module 4 UI: edit, reorder, conflicts, duplicate, delete, filters, bulk actions, history and CSV. */

const API = `${API_ORIGIN}/api/`;
const TOKEN_KEY = 'proofloop-auth-token';
const runId = Date.now();
const ORG = `E2E TcLifeUi ${runId}`;

test.describe.configure({ mode: 'serial' });

let api: APIRequestContext;
let token: string;
let userId: string;

test.beforeAll(async () => {
  const anon = await request.newContext({ baseURL: API });
  const reg = await (
    await anon.post('auth/register', {
      data: { email: `e2e-tclifeui-${runId}@example.com`, password: 'Passw0rd!', firstName: 'Tess', lastName: 'Ter', organizationName: ORG },
    })
  ).json();
  token = reg.token;
  userId = reg.user.id;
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
  await page.goto('/login');
  await page.evaluate(([k, t]) => localStorage.setItem(k, t), [TOKEN_KEY, token] as const);
});

const newProject = async (name: string) => (await (await api.post('projects', { data: { name } })).json()).id as string;

async function create(projectId: string, tcId: string, extra: object = {}): Promise<string> {
  const res = await api.post(`projects/${projectId}/test-cases`, {
    data: { tcId, title: `${tcId} title`, priority: 'HIGH', testType: 'UI', automationStatus: 'MANUAL', ...extra },
  });
  expect(res.status()).toBe(201);
  return (await res.json()).id;
}

const steps = (...actions: string[]) => actions.map((action) => ({ action, expectedResult: `${action} done` }));
const dataRows = (page: Page) => page.getByRole('row').filter({ hasNot: page.getByRole('columnheader') });
const openStudio = (page: Page, projectId: string, query = '') => page.goto(`/projects/${projectId}/test-cases${query}`);

test('edit_reorderStepsWithKeyboard_savesNewOrderAndKeepsFocusOnTheStep', async ({ page }) => {
  const id = await create(await newProject('Edit'), 'TC-1', { steps: steps('First action', 'Second action', 'Third action') });
  await page.goto(`/test-cases/${id}`);
  await page.getByRole('button', { name: 'Edit' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit TC-1' });
  await expect(dialog.getByLabel('Test Case ID')).toBeDisabled();

  await dialog.getByRole('button', { name: 'Move step 3 up' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Move step 2 up' })).toBeFocused();
  await page.keyboard.press('Enter');
  // At the top "up" is disabled, so focus goes to the other button of the same step.
  await expect(dialog.getByRole('button', { name: 'Move step 1 down' })).toBeFocused();
  await expect(dialog.getByLabel('Step 1 action')).toHaveValue('Third action');
  await dialog.getByRole('button', { name: 'Remove step 3' }).click();
  await dialog.getByLabel('Title').fill('Edited title');
  await dialog.getByLabel('Tags (Optional)').fill('Smoke, login');
  await dialog.getByRole('button', { name: 'Save Changes' }).click();

  await expect(dialog).toBeHidden();
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Edited title', level: 1 })).toBeVisible();
  await expect(main.getByText(/^(First|Second|Third) action$/)).toHaveText(['Third action', 'First action']);
  await expect(main.getByRole('list', { name: 'Tags' }).getByRole('listitem')).toHaveText(['smoke', 'login']);
});

test('edit_changedBySomeoneElse_showsConflictAndLoadsLatest', async ({ page }) => {
  const id = await create(await newProject('Conflict'), 'TC-1', { steps: steps('Open page') });
  await page.goto(`/test-cases/${id}`);
  await page.getByRole('button', { name: 'Edit' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit TC-1' });
  await dialog.getByLabel('Title').fill('Mine');
  const { updatedAt } = await (await api.get(`test-cases/${id}`)).json();
  expect((await api.patch(`test-cases/${id}`, { data: { updatedAt, title: 'Theirs' } })).status()).toBe(200);

  await dialog.getByRole('button', { name: 'Save Changes' }).click();
  await expect(dialog.getByRole('alert')).toContainText('changed by someone else');
  await dialog.getByRole('button', { name: 'Discard my changes and load latest' }).click();
  await expect(dialog.getByLabel('Title')).toHaveValue('Theirs');
  await dialog.getByLabel('Title').fill('Merged');
  await dialog.getByRole('button', { name: 'Save Changes' }).click();

  await expect(page.getByRole('heading', { name: 'Merged', level: 1 })).toBeVisible();
});

test('unknownStoredValues_listDetailAndEdit_renderAndCanBeSaved', async ({ page }) => {
  const projectId = await newProject('Legacy');
  const { id } = await prisma.testCase.create({
    data: { tcId: 'TC-AI', title: 'Generated', priority: 'CRITICAL', testType: 'MANUAL', automationStatus: 'NOT_AUTOMATED', projectId },
  });
  await openStudio(page, projectId);
  await expect(dataRows(page).first()).toContainText('NOT AUTOMATED');

  await page.goto(`/test-cases/${id}`);
  await expect(page.getByText('CRITICAL • MANUAL')).toBeVisible();
  await page.getByRole('button', { name: 'Edit' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit TC-AI' });
  await expect(dialog.getByLabel('Type')).toHaveValue('MANUAL');
  await dialog.getByLabel('Title').fill('Generated, reviewed');
  await dialog.getByLabel('Automation').selectOption('MANUAL');
  await dialog.getByRole('button', { name: 'Save Changes' }).click();

  await expect(page.getByRole('heading', { name: 'Generated, reviewed', level: 1 })).toBeVisible();
  expect(await prisma.testCase.findUniqueOrThrow({ where: { id } })).toMatchObject({ testType: 'MANUAL', automationStatus: 'MANUAL' });
});

test('detail_executionsAndDefects_showHistoryLastResultAndHints', async ({ page }) => {
  const projectId = await newProject('History');
  const id = await create(projectId, 'TC-1');
  const execution = (status: string, day: number) => ({ create: { testCaseId: id, status, executedAt: new Date(2026, 0, day), executedById: userId } });
  await prisma.testCycle.create({ data: { cycleId: 'CYC-001', name: 'Sprint 1', projectId, executions: execution('PASSED', 1) } });
  await prisma.testCycle.create({ data: { cycleId: 'CYC-002', name: 'Sprint 2', projectId, executions: execution('FAILED', 2) } });
  await prisma.defect.create({
    data: { bugId: 'BUG-7', title: 'Login broken', description: 'd', severity: 'HIGH', status: 'OPEN', projectId, reporterId: userId, testCaseId: id },
  });

  await page.goto(`/test-cases/${id}`);

  await expect(page.getByText('Last result: FAILED')).toBeVisible();
  const history = page.getByRole('region', { name: 'Execution History' });
  await expect(history.getByRole('link')).toHaveText(['CYC-002: Sprint 2', 'CYC-001: Sprint 1']);
  await expect(history.getByText('by Tess Ter')).toHaveCount(2);
  await expect(page.getByRole('region', { name: 'Linked Defects' })).toContainText('BUG-7: Login broken');
  await expect(page.getByRole('region', { name: 'Design hints' })).toContainText('Has no steps');

  await page.getByRole('button', { name: 'Delete' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Delete TC-1?' });
  await expect(dialog).toContainText('2 execution results');
  await expect(dialog).toContainText('1 linked defect will be kept but unlinked');
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/test-cases$`));
  await expect(page.getByText('No test cases designed')).toBeVisible();
});

test('list_duplicateAndDelete_updateTheTable', async ({ page }) => {
  const projectId = await newProject('Row actions');
  await create(projectId, 'TC-009', { steps: steps('Open page') });
  await openStudio(page, projectId);

  await page.getByRole('button', { name: 'Duplicate TC-009' }).click();
  await expect(page.getByText('TC-009 duplicated as TC-010.')).toBeVisible();
  await expect(dataRows(page)).toHaveCount(2);
  await expect(dataRows(page).first()).toContainText('TC-009 title (copy)');

  await page.getByRole('button', { name: 'Delete TC-010' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(dataRows(page)).toHaveCount(2);
  await page.getByRole('button', { name: 'Delete TC-010' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(dataRows(page)).toHaveCount(1);
});

test('filters_searchTagSortAndPaging_followTheUrl', async ({ page }) => {
  const projectId = await newProject('Filters');
  await prisma.testCase.createMany({
    data: Array.from({ length: 55 }, (_, i) => ({
      tcId: `TC-${i + 1}`, title: i === 54 ? 'Checkout total' : `Case ${i + 1}`, priority: 'LOW', testType: 'API', automationStatus: 'MANUAL',
      tags: i < 2 ? ['smoke'] : [], projectId,
    })),
  });
  await openStudio(page, projectId, '?sort=tcId-asc');
  await expect(dataRows(page)).toHaveCount(50);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(dataRows(page)).toHaveCount(5);
  await expect(dataRows(page).last()).toContainText('TC-55');

  await page.getByLabel('Search test cases').fill('checkout');
  await expect(dataRows(page)).toHaveCount(1);
  await expect(page).toHaveURL(/q=checkout/);
  await expect(page).not.toHaveURL(/page=/);

  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByLabel('Search test cases')).toHaveValue('');
  await page.getByLabel('Filter by tag').selectOption('smoke');
  await expect(dataRows(page)).toHaveCount(2);
  await page.getByLabel('Filter by priority').selectOption('HIGH');
  await expect(page.getByText('No matching test cases')).toBeVisible();

  await page.goBack();
  await expect(dataRows(page)).toHaveCount(2);
});

test('bulk_tagAndDeleteSelection_changesOnlySelectedRows', async ({ page }) => {
  const projectId = await newProject('Bulk');
  for (const tcId of ['TC-1', 'TC-2', 'TC-3']) await create(projectId, tcId);
  await openStudio(page, projectId);

  await page.getByLabel('Select TC-1').check();
  await page.getByLabel('Select TC-2').check();
  await page.getByRole('combobox', { name: 'Bulk action' }).selectOption('Add tags');
  await page.getByRole('textbox', { name: 'Tags' }).fill('nightly');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByText('2 test cases updated.')).toBeVisible();
  await expect(dataRows(page).filter({ hasText: 'nightly' })).toHaveCount(2);

  await page.getByLabel('Select all test cases on this page').check();
  await page.getByLabel('Select TC-3').uncheck();
  await page.getByRole('button', { name: 'Delete selected' }).click();
  await page.getByRole('alertdialog', { name: 'Delete 2 test cases?' }).getByRole('button', { name: 'Delete' }).click();
  await expect(dataRows(page)).toHaveCount(1);
  await expect(dataRows(page)).toContainText('TC-3');
});

test('import_errorsThenCorrectedFile_importsAllAndExportsThemAgain', async ({ page }) => {
  const projectId = await newProject('CSV');
  await openStudio(page, projectId);
  await page.getByRole('button', { name: 'Import CSV' }).click();
  const dialog = page.getByRole('dialog', { name: 'Import Test Cases' });
  const choose = (text: string) => dialog.getByLabel('CSV file').setInputFiles({ name: 'cases.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
  const importButton = dialog.getByRole('button', { name: /^Import/ });

  await choose('Title,Priority\nGood,HIGH\nBad,URGENT\n');
  await expect(dialog.getByRole('alert')).toContainText('1 error found');
  await expect(dialog.getByRole('row', { name: /^3 Priority Invalid priority "URGENT"/ })).toBeVisible();
  await expect(importButton).toBeDisabled();

  await choose('Title,Priority,Step Action,Expected Result\n=Good,HIGH,Open page,Page shown\n,,Click,Done\nBetter,LOW,,\n');
  await expect(dialog.getByText('2 test cases ready to import.')).toBeVisible();
  await importButton.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('2 test cases imported.')).toBeVisible();
  await expect(dataRows(page)).toHaveCount(2);
  await expect(dataRows(page).first().getByRole('cell').nth(3)).toHaveText('2');

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
  const csv = await readFile(await download.path(), 'utf8');
  expect(csv.startsWith('\uFEFFID,Title,')).toBe(true);
  expect(csv).toContain("TC-001,'=Good,");
});

test('phoneWidth_studioWithRows_pageDoesNotScrollSideways', async ({ page }) => {
  const projectId = await newProject('Phone');
  await create(projectId, 'TC-1', { tags: ['smoke'], steps: steps('Open page') });
  await page.setViewportSize({ width: 390, height: 800 });
  await openStudio(page, projectId);
  await page.getByLabel('Select TC-1').check();

  const overflow = () => page.getByRole('main').evaluate((main) => main.scrollWidth - main.clientWidth);
  expect(await overflow()).toBe(0);
  await page.getByRole('link', { name: 'TC-1' }).click();
  await expect(page.getByRole('heading', { name: 'Execution History' })).toBeVisible();
  expect(await overflow()).toBe(0);
});

test('viewer_studioAndDetail_showNoWriteControls', async ({ page }) => {
  const projectId = await newProject('Viewer');
  const id = await create(projectId, 'TC-1');
  await prisma.user.update({ where: { id: userId }, data: { role: 'VIEWER' } });

  await openStudio(page, projectId);
  await expect(dataRows(page)).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Export CSV' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Import|Edit|Duplicate|Delete/ })).toHaveCount(0);
  await expect(page.getByRole('checkbox')).toHaveCount(0);

  await page.goto(`/test-cases/${id}`);
  await expect(page.getByRole('heading', { name: 'Execution History' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Edit|Duplicate|Delete/ })).toHaveCount(0);
});
