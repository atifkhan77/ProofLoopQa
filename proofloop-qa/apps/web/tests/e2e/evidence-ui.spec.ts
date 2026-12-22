import { test, expect, request, type APIRequestContext, type Page } from '@playwright/test';
import { prisma } from '@proofloop/prisma';
import { API_ORIGIN } from './helpers/env';
import { evidenceStore, PNG, seedRun, TRACE } from './helpers/evidence';

/** Module 9 Evidence Explorer page: empty state, gallery, keyboard viewer, trace download, viewer role, paging. */

const API = `${API_ORIGIN}/api/`;
const TOKEN_KEY = 'proofloop-auth-token';
const runId = Date.now();
const ORG_PREFIX = `E2E EvidenceUI ${runId}`;

test.describe.configure({ mode: 'serial' });

let anon: APIRequestContext;
let adminToken: string;
let viewerToken: string;
let projectId: string;
let filesRunId: string;
let emptyRunId: string;

async function register(tag: string) {
  const res = await anon.post('auth/register', {
    data: { email: `e2e-evidence-ui-${tag}-${runId}@example.com`, password: 'Passw0rd!', firstName: 'E', lastName: tag, organizationName: `${ORG_PREFIX} ${tag}` },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { token: string; user: { id: string; organizationId: string } };
}

test.beforeAll(async () => {
  anon = await request.newContext({ baseURL: API });
  const admin = await register('admin');
  adminToken = admin.token;
  const viewer = await register('viewer');
  viewerToken = viewer.token;
  await prisma.user.update({ where: { id: viewer.user.id }, data: { role: 'VIEWER', organizationId: admin.user.organizationId } });

  projectId = (await prisma.project.create({ data: { name: 'Evidence UI', organizationId: admin.user.organizationId } })).id;
  const suite = await prisma.automationProject.create({ data: { name: 'Checkout suite', framework: 'PLAYWRIGHT', projectId } });
  // 20 older runs, so that the list has a second page.
  await prisma.automationExecution.createMany({
    data: Array.from({ length: 20 }, (_, index) => ({
      runId: `RUN-${String(index + 1).padStart(3, '0')}`, status: 'PASSED', trigger: 'MANUAL', automationProjectId: suite.id, createdAt: new Date(2026, 0, 1, 0, index),
    })),
  });
  const withFiles = await seedRun(
    { runId: 'RUN-021', automationProjectId: suite.id, failedCount: 1, logs: 'token: ***', createdAt: new Date(2026, 0, 2) },
    [
      { name: 'screenshot', content: PNG, testTitle: 'login' },
      { name: 'notes', content: Buffer.from('<b>plain text</b>'), testTitle: 'login' },
      { name: 'trace', content: TRACE, testTitle: 'login' },
    ],
    true,
  );
  filesRunId = withFiles.run.id;
  emptyRunId = (await seedRun({ runId: 'RUN-022', automationProjectId: suite.id, failedCount: 1, createdAt: new Date(2026, 0, 3) })).run.id;
});

test.afterAll(async () => {
  await anon?.dispose();
  await prisma.organization.deleteMany({ where: { name: { startsWith: ORG_PREFIX } } });
  if (filesRunId) await evidenceStore.removeExecution(filesRunId);
  await prisma.$disconnect();
});

async function open(page: Page, token: string, query = '') {
  await page.goto('/login');
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [TOKEN_KEY, token] as const);
  await page.goto(`/projects/${projectId}/evidence${query}`);
}

test('page_failedRunWithoutFiles_saysSoAndShowsNoFiles', async ({ page }) => {
  await open(page, adminToken, `?run=${emptyRunId}`);

  await expect(page.getByText('No files were captured for this run.')).toBeVisible();
  await expect(page.getByText('No console log was stored for this run.')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Captured files' })).toHaveCount(0);
});

test('viewer_keyboard_opensMovesAndReturnsFocus', async ({ page }) => {
  await open(page, adminToken);
  await page.getByRole('button', { name: /RUN-021/ }).click();
  await expect(page).toHaveURL(new RegExp(`run=${filesRunId}`));
  await expect(page.getByRole('note')).toContainText('This run used secret variables');
  await expect(page.getByLabel('Console output')).toHaveText('token: ***');

  const view = page.getByRole('button', { name: 'View screenshot of login' });
  await view.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'screenshot of login' });
  await expect(dialog.getByRole('img', { name: 'screenshot of login' })).toBeVisible();
  expect(await dialog.getByRole('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1);

  await page.keyboard.press('ArrowRight');
  // Markup in an attachment is shown as text.
  await expect(page.getByRole('dialog', { name: 'notes of login' }).getByLabel('notes of login')).toHaveText('<b>plain text</b>');
  await expect(page.getByRole('dialog')).toContainText('File 2 of 2'); // the trace is download only

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(view).toBeFocused();
});

test('trace_writer_downloadsItAndSeesHowToOpenIt', async ({ page }) => {
  await open(page, adminToken, `?run=${filesRunId}`);

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download trace of login' }).click()]);

  expect(download.suggestedFilename()).toMatch(/^RUN-021-trace-[0-9a-f]{8}\.zip$/);
  await expect(page.getByText(`npx playwright show-trace ${download.suggestedFilename()}`)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Root cause analysis' })).toHaveAttribute('href', `/projects/${projectId}/root-cause`);
});

test('trace_viewer_isExplainedInsteadOfOffered', async ({ page }) => {
  await open(page, viewerToken, `?run=${filesRunId}`);

  await expect(page.getByText('Only QA engineers, QA leads and admins can download this file.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download trace of login' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Download screenshot of login' })).toBeVisible();
});

test('list_pagingAndFilters_useTheServerAndTheUrl', async ({ page }) => {
  await open(page, adminToken);
  const runs = page.getByRole('region', { name: 'Runs' });
  await expect(runs.getByRole('heading')).toHaveText('Execution runs (22)');

  await runs.getByRole('button', { name: 'Next' }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(runs.getByRole('listitem')).toHaveCount(2);

  await page.getByRole('combobox', { name: /^Files/ }).selectOption('trace');
  await expect(runs.getByRole('heading')).toHaveText('Execution runs (1)');
  await expect(page).not.toHaveURL(/page=2/);

  await page.getByRole('combobox', { name: /^Status/ }).selectOption('PASSED');
  await expect(runs.getByText('No runs match these filters.')).toBeVisible();

  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByLabel('Run number').fill('run-005');
  await page.getByLabel('Run number').press('Enter');
  await expect(runs.getByRole('listitem')).toHaveCount(1);
});

test('page_narrowScreen_hasNoHorizontalScroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page, adminToken, `?run=${filesRunId}`);
  await expect(page.getByRole('list', { name: 'Captured files' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
