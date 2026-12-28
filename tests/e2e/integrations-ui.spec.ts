import http from 'node:http';
import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';
import { prisma } from '@proofloop/prisma';
import { API_ORIGIN, TARGET_PORT } from './helpers/env';

/** Integrations page: save, keep, test, toggle and delete settings; sync panel; read-only roles. */

const runId = Date.now();
const ORG_PREFIX = `E2E IntegrationsUI ${runId}`;
const HOOK = `http://127.0.0.1:${TARGET_PORT}/services/test-fake-webhook`;

test.describe.configure({ mode: 'serial' });

let anon: APIRequestContext;
let admin: APIRequestContext;
let adminToken: string;
let viewerToken: string;
let projectId: string;
let server: http.Server;

async function register(tag: string) {
  const res = await anon.post('auth/register', {
    data: { email: `e2e-integrations-ui-${tag}-${runId}@example.com`, password: 'Passw0rd!', firstName: 'I', lastName: tag, organizationName: `${ORG_PREFIX} ${tag}` },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { token: string; user: { id: string; organizationId: string } };
}

async function open(page: Page, token: string) {
  await page.addInitScript((value) => localStorage.setItem('proofloop-auth-token', value), token);
  await page.goto(`/projects/${projectId}/integrations`);
  await expect(page.getByRole('heading', { name: 'Slack Incoming Webhooks' })).toBeVisible();
}

test.beforeAll(async () => {
  anon = await request.newContext({ baseURL: `${API_ORIGIN}/api/` });
  const owner = await register('admin');
  const reader = await register('viewer');
  await prisma.user.update({ where: { id: reader.user.id }, data: { role: 'VIEWER', organizationId: owner.user.organizationId } });
  [adminToken, viewerToken] = [owner.token, reader.token];
  admin = await request.newContext({ baseURL: `${API_ORIGIN}/api/`, extraHTTPHeaders: { Authorization: `Bearer ${adminToken}` } });
  projectId = (await (await admin.post('projects', { data: { name: 'Integrations UI' } })).json()).id;
  for (const defect of [{ title: 'With ticket', jiraTicketId: 'no-key' }, { title: 'Without ticket' }]) {
    await admin.post(`projects/${projectId}/defects`, { data: { description: 'x', severity: 'LOW', ...defect } });
  }
  server = http.createServer((_req, res) => res.end('ok'));
  await new Promise<void>((resolve) => server.listen(TARGET_PORT, '127.0.0.1', resolve));
});

test.afterAll(async () => {
  await Promise.all([anon, admin].map((c) => c?.dispose()));
  const orgs = { name: { startsWith: ORG_PREFIX } };
  await prisma.defect.deleteMany({ where: { project: { organization: orgs } } });
  await prisma.organization.deleteMany({ where: orgs });
  await prisma.$disconnect();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test('slack_saveTestDisableDelete', async ({ page }) => {
  // Arrange
  await open(page, adminToken);
  const card = page.getByRole('region', { name: 'Slack Incoming Webhooks' });

  // Act + Assert: each step builds on the stored result of the one before
  await card.getByLabel(/Webhook URL/).fill(HOOK);
  await card.getByRole('button', { name: 'Save Slack Settings' }).click();
  await expect(card.getByRole('status')).toHaveText('Slack integration saved successfully');

  await card.getByLabel(/Webhook URL/).fill('');
  await card.getByRole('button', { name: 'Test Webhook' }).click();
  await expect(card.getByRole('status')).toHaveText('Slack test notification sent successfully');

  await card.getByRole('button', { name: 'Disable Slack' }).click();
  await expect(card.getByText('Disabled', { exact: true })).toBeVisible();

  await card.getByRole('button', { name: 'Delete Slack' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(card.getByText('Not configured')).toBeVisible();
  expect(await prisma.integration.count({ where: { projectId } })).toBe(0);
});

test('jira_tokenIsNeverShown_blankKeepsIt', async ({ page }) => {
  // Arrange
  await open(page, adminToken);
  const card = page.getByRole('region', { name: 'Jira 2-Way Sync' });
  await card.getByLabel(/Jira Host URL/).fill('https://93.184.215.14');
  await card.getByLabel(/Jira User Email/).fill('bot@example.com');
  await card.getByLabel(/API Token/).fill('test-fake-token');
  await card.getByLabel(/Jira Project Key/).fill('proj');

  // Act
  await card.getByRole('button', { name: 'Save Jira Settings' }).click();
  await expect(card.getByRole('status')).toHaveText('Jira integration saved successfully');
  await page.reload();
  await card.getByLabel(/Issue Type/).fill('Task');
  await card.getByRole('button', { name: 'Save Jira Settings' }).click();

  // Assert
  await expect(card.getByRole('status')).toHaveText('Jira integration saved successfully');
  await expect(card.getByLabel(/API Token/)).toHaveValue('');
  await expect(card.getByLabel(/API Token/)).toHaveAttribute('placeholder', /unchanged/);
  await expect(card.getByLabel(/Jira Project Key/)).toHaveValue('PROJ');
});

test('syncPanel_listsDefects_andReportsFailures', async ({ page }) => {
  // Arrange
  await open(page, adminToken);
  const panel = page.getByRole('region', { name: 'Defects and Jira issues' });
  await expect(panel.getByText(/With ticket/)).toBeVisible();

  // Act
  await panel.getByRole('button', { name: 'Sync all linked defects' }).click();

  // Assert
  await expect(panel.getByRole('alert')).toContainText('1 failed');
  await panel.getByRole('button', { name: /^Sync: / }).click();
  await expect(panel.getByRole('alert')).toHaveText('The ticket ID is not a Jira issue key');
  await panel.getByRole('button', { name: 'Without issue' }).click();
  await expect(panel.getByText(/Without ticket/)).toBeVisible();
  await expect(panel.getByRole('button', { name: /^Create issue: / })).toBeEnabled();
});

test('viewer_seesNoActions_andPageFitsPhone', async ({ page }) => {
  // Arrange
  await page.setViewportSize({ width: 390, height: 800 });

  // Act
  await open(page, viewerToken);

  // Assert
  await expect(page.getByText('Only administrators and QA leads can change these settings.')).toBeVisible();
  await expect(page.getByLabel(/Jira Host URL/)).toBeDisabled();
  await expect(page.getByRole('button', { name: /Save|Test|Delete|Disable|Sync|Create issue/ })).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
