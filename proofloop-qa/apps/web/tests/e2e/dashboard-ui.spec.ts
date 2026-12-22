import { API_ORIGIN } from './helpers/env';
import { test, expect, request, type Page } from '@playwright/test';
import { prisma, type Role } from '@proofloop/prisma';

/** Module 16 UI: dashboard figures, project edit/delete, app shell (mobile menu, skip link, focus, error boundary). */

const runId = Date.now();
const ORG = `E2E DashUi ${runId}`;
const TOKEN_KEY = 'proofloop-auth-token';
const PROJECT = `Dash Project ${runId}`;
const PHONE = { width: 390, height: 844 };

test.describe.configure({ mode: 'serial' });

let token: string;
let userId: string;
let projectId: string;

test.beforeAll(async () => {
  const anon = await request.newContext({ baseURL: `${API_ORIGIN}/api/` });
  const res = await anon.post('auth/register', {
    data: { email: `e2e-dashui-${runId}@example.com`, password: 'Passw0rd!', firstName: 'Dana', lastName: 'Lead', organizationName: ORG },
  });
  expect(res.status()).toBe(201);
  const body = await res.json();
  token = body.token;
  userId = body.user.id;
  const project = await anon.post('projects', { data: { name: PROJECT }, headers: { Authorization: `Bearer ${token}` } });
  projectId = (await project.json()).id;
  await anon.dispose();
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [TOKEN_KEY, token] as const);
});

test.afterAll(async () => {
  await prisma.defect.deleteMany({ where: { project: { organization: { name: ORG } } } });
  await prisma.organization.deleteMany({ where: { name: ORG } });
  await prisma.$disconnect();
});

const setRole = (role: Role) => prisma.user.update({ where: { id: userId }, data: { role } });
const card = (page: Page) => page.getByRole('article').filter({ hasText: PROJECT });
const hasHorizontalScroll = (page: Page) =>
  page.evaluate(() => {
    const main = document.querySelector('main')!;
    return document.documentElement.scrollWidth > window.innerWidth || main.scrollWidth > main.clientWidth;
  });

// ---------- Dashboard ----------

test('dashboard_projectWithoutData_saysNoDataInsteadOfZero', async ({ page }) => {
  await page.goto('/');
  await expect(card(page).getByText('No data')).toHaveCount(2);
  await expect(card(page).getByText('No runs yet')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Quality overview' }).getByText('No recorded test results yet')).toBeVisible();
});

test('dashboard_withRecordedData_showsTheFigures', async ({ page }) => {
  const testCase = await prisma.testCase.create({
    data: { tcId: 'TC-1', title: 'Pay', priority: 'HIGH', testType: 'UI', automationStatus: 'MANUAL', projectId },
  });
  await prisma.testCycle.create({
    data: {
      cycleId: 'CYC-001', name: 'Sprint', status: 'IN_PROGRESS', projectId,
      executions: { create: { testCaseId: testCase.id, status: 'PASSED', executedAt: new Date() } },
    },
  });
  await prisma.defect.create({ data: { bugId: 'BUG-1', title: 'b', description: 'd', severity: 'CRITICAL', status: 'OPEN', projectId, reporterId: userId } });

  await page.goto('/');

  await expect(card(page).getByText('100%')).toBeVisible();
  await expect(card(page).getByText('1 critical · 0 high')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Quality overview' }).getByText('1 of 1 test cases, latest result')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Recent activity' }).getByText('Project created')).toBeVisible();
});

test('dashboard_loadError_offersRetry', async ({ page }) => {
  await page.route('**/api/projects/dashboard/summary', (route) => route.fulfill({ status: 500, body: '{}' }));
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Failed to load projects');
  await page.unroute('**/api/projects/dashboard/summary');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(card(page)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('dashboardAndProject_onPhone_haveNoHorizontalScroll', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/');
  await expect(card(page)).toBeVisible();
  expect(await hasHorizontalScroll(page)).toBe(false);
  await page.getByRole('link', { name: PROJECT }).click();
  await expect(page.getByRole('button', { name: 'Delete Project' })).toBeVisible();
  expect(await hasHorizontalScroll(page)).toBe(false);
});

test('viewer_seesNeitherActivityNorProjectActions', async ({ page }) => {
  await setRole('VIEWER');
  try {
    await page.goto('/');
    await expect(card(page)).toBeVisible();
    await expect(page.getByRole('region', { name: 'Recent activity' })).toHaveCount(0);
    await page.getByRole('link', { name: PROJECT }).click();
    await expect(page.getByRole('heading', { name: PROJECT, level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: /Edit Project|Delete Project/ })).toHaveCount(0);
  } finally {
    await setRole('ADMIN');
  }
});

// ---------- App shell ----------

test('mobileMenu_opensTrapsFocusAndReturnsIt', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/');
  const menuButton = page.getByRole('button', { name: 'Open navigation' });
  await menuButton.click();
  const drawer = page.getByRole('dialog', { name: 'Navigation' });
  await expect(drawer).toBeVisible();

  await page.keyboard.press('Shift+Tab');
  expect(await drawer.evaluate((element) => element.contains(document.activeElement))).toBe(true);

  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(menuButton).toBeFocused();
});

test('mobileMenu_linkClick_navigatesAndCloses', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open navigation' }).click();
  const drawer = page.getByRole('dialog', { name: 'Navigation' });
  await drawer.getByRole('link', { name: 'Risk Analysis' }).click();
  await expect(page).toHaveURL(/\/risks$/);
  await expect(drawer).toBeHidden();
});

test('skipLink_isFirstTabStopAndFocusesTheContent', async ({ page }) => {
  await page.goto('/');
  await expect(card(page)).toBeVisible();
  await page.keyboard.press('Tab');
  const skipLink = page.getByRole('link', { name: 'Skip to main content' });
  await expect(skipLink).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
});

test('navigation_movesFocusToContentAndMarksTheSection', async ({ page }) => {
  await page.goto('/');
  const menu = page.getByRole('navigation', { name: 'Main' });
  await menu.getByRole('link', { name: 'Risk Analysis' }).click();
  await expect(page.getByRole('main')).toBeFocused();
  await expect(menu.getByRole('link', { name: 'Risk Analysis' })).toHaveAttribute('aria-current', 'page');

  await page.goto(`/projects/${projectId}/risks`);
  await expect(menu.getByRole('link', { name: 'Risk Analysis' })).toHaveAttribute('aria-current', 'true');
  await expect(menu.getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current');
});

test('failingPage_keepsTheShellAndRecoversOnNavigation', async ({ page }) => {
  // A shape the page cannot render makes React throw, like a defect in the page itself.
  await page.route('**/api/projects/dashboard/summary', (route) => route.fulfill({ json: { totals: null, projects: [{}], recentActivity: null } }));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'This page could not be displayed' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Risk Analysis' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'This page could not be displayed' })).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('link', { name: new RegExp(PROJECT) })).toBeVisible();
});

// ---------- Edit and delete ----------

test('editProject_savesNameAndDescription', async ({ page }) => {
  await page.goto(`/projects/${projectId}`);
  await page.getByRole('button', { name: 'Edit Project' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit Project' });
  await expect(dialog.getByLabel('Project Name')).toHaveValue(PROJECT);
  await dialog.getByLabel('Project Name').fill(`${PROJECT} v2`);
  await dialog.getByLabel('Description (Optional)').fill('Edited description');
  await dialog.getByRole('button', { name: 'Save Changes' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: `${PROJECT} v2`, level: 1 })).toBeVisible();
  await expect(page.getByText('Edited description')).toBeVisible();
});

test('deleteProject_requiresTheTypedNameAndStatesTheLoss', async ({ page }) => {
  await page.goto(`/projects/${projectId}`);
  await page.getByRole('button', { name: 'Delete Project' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Delete project' });
  await expect(dialog.getByRole('listitem')).toHaveText(['1 test case', '1 test cycle', '1 defect']);
  const confirm = dialog.getByRole('button', { name: 'Delete Project' });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('textbox').fill(PROJECT); // the old name
  await expect(confirm).toBeDisabled();

  await dialog.getByRole('textbox').fill(`${PROJECT} v2`);
  await confirm.click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText('No projects yet')).toBeVisible();
  expect(await prisma.project.count({ where: { id: projectId } })).toBe(0);
});
