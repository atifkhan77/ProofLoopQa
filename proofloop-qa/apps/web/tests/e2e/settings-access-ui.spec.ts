import { test, expect, request, type APIRequestContext, type Page } from '@playwright/test';
import { prisma } from '@proofloop/prisma';
import { API_ORIGIN } from './helpers/env';

/** Settings page tabs and the invitation page, as an administrator, an invitee and a viewer. */

const API = `${API_ORIGIN}/api/`;
const TOKEN_KEY = 'proofloop-auth-token';
const runId = Date.now();
const ORG_NAME = `E2E Access UI ${runId}`;
const PASSWORD = 'Passw0rd!';
const ADMIN_EMAIL = `e2e-access-ui-admin-${runId}@example.com`;
const INVITEE_EMAIL = `e2e-access-ui-invitee-${runId}@example.com`;

test.describe.configure({ mode: 'serial' });

let anon: APIRequestContext;
let inviteUrl: string;

test.beforeAll(async () => {
  anon = await request.newContext({ baseURL: API });
  const res = await anon.post('auth/register', {
    data: { email: ADMIN_EMAIL, password: PASSWORD, firstName: 'Ada', lastName: 'Admin', organizationName: ORG_NAME },
  });
  expect(res.status()).toBe(201);
});

test.afterAll(async () => {
  await anon?.dispose();
  await prisma.organization.deleteMany({ where: { name: ORG_NAME } });
  await prisma.$disconnect();
});

async function openSettings(page: Page, email: string, tab: string) {
  const { token } = await (await anon.post('auth/login', { data: { email, password: PASSWORD } })).json();
  await page.goto('/login');
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [TOKEN_KEY, token] as const);
  await page.goto('/settings');
  await page.getByRole('tab', { name: tab }).click();
}

test('invitations_adminCreatesInvitation_showsTheLinkOnce', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openSettings(page, ADMIN_EMAIL, 'Invitations');
  await expect(page.getByText('Nobody has been invited yet.')).toBeVisible();

  await page.getByRole('button', { name: 'Create invitation' }).click();
  await expect(page.getByRole('alert')).toHaveText('Invalid email address');

  await page.getByLabel('Email address').fill(INVITEE_EMAIL);
  await page.getByLabel('Role').selectOption('VIEWER');
  await page.getByRole('button', { name: 'Create invitation' }).click();

  const link = page.getByLabel(`Invitation link for ${INVITEE_EMAIL}`);
  await expect(link).toHaveValue(/\/accept-invite\?token=[\w-]{43}$/);
  inviteUrl = await link.inputValue();
  await page.getByRole('button', { name: 'Copy' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(inviteUrl);
  await expect(page.getByRole('row', { name: new RegExp(INVITEE_EMAIL) })).toContainText('Pending');

  await page.reload(); // the open tab is part of the URL
  await expect(page.getByRole('row', { name: new RegExp(INVITEE_EMAIL) })).toBeVisible();
  await expect(link).toHaveCount(0);
});

test('acceptInvite_whileSignedIn_asksToSignOutFirst', async ({ page }) => {
  await openSettings(page, ADMIN_EMAIL, 'Invitations');

  await page.goto(inviteUrl);
  await expect(page.getByText(`You are signed in as ${ADMIN_EMAIL}`)).toBeVisible();
  await expect(page.getByLabel('First Name')).toHaveCount(0);

  await page.getByRole('button', { name: 'Sign out and continue' }).click();
  await expect(page.getByLabel('First Name')).toBeVisible();
  await expect(page).toHaveURL(inviteUrl);
});

test('acceptInvite_validLink_createsTheAccountAndSignsIn', async ({ page }) => {
  await page.goto(inviteUrl);
  await expect(page.getByRole('heading', { name: `Join ${ORG_NAME}` })).toBeVisible();
  await expect(page.getByText(INVITEE_EMAIL)).toBeVisible();

  await page.getByLabel('First Name').fill('V'.repeat(51));
  await page.getByLabel('Last Name').fill('Viewer');
  await page.getByLabel('Password', { exact: true }).fill('password123');
  await page.getByLabel('Confirm Password').fill('different');
  await page.getByRole('button', { name: 'Join organization' }).click();
  await expect(page.getByText('Passwords do not match')).toBeVisible();
  await expect(page.getByText('First name must be at most 50 characters')).toBeVisible();
  await page.getByLabel('First Name').fill('Vera');

  await page.getByLabel('Confirm Password').fill('password123');
  await page.getByRole('button', { name: 'Join organization' }).click();
  await expect(page.getByRole('alert')).toHaveText('This password is too common');

  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Join organization' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
});

test('register_namesOverTheLimit_showsFieldErrors', async ({ page }) => {
  await page.goto('/register');
  await page.getByLabel('First Name').fill('f'.repeat(51));
  await page.getByLabel('Last Name').fill('l'.repeat(51));
  await page.getByLabel('Organization Name').fill('o'.repeat(101));
  await page.getByRole('button', { name: 'Create Account' }).click();

  await expect(page.getByText('First name must be at most 50 characters')).toBeVisible();
  await expect(page.getByText('Last name must be at most 50 characters')).toBeVisible();
  await expect(page.getByText('Organization name must be at most 100 characters')).toBeVisible();
});

test('acceptInvite_usedOrIncompleteLink_explainsWhatToDo', async ({ page }) => {
  await page.goto(inviteUrl);
  await expect(page.getByRole('alert')).toHaveText('This invitation is invalid or has expired');
  await expect(page.getByText('Ask your administrator for a new link.')).toBeVisible();

  await page.goto('/accept-invite');
  await expect(page.getByRole('alert')).toHaveText('This invitation link is incomplete.');
});

test('invitations_adminRevokes_marksItRevoked', async ({ page }) => {
  await openSettings(page, ADMIN_EMAIL, 'Invitations');
  const email = `e2e-access-ui-revoked-${runId}@example.com`;
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Create invitation' }).click();

  await page.getByRole('button', { name: `Revoke invitation for ${email}` }).click();
  await page.getByRole('alertdialog', { name: 'Revoke invitation' }).getByRole('button', { name: 'Revoke' }).click();

  await expect(page.getByRole('row', { name: new RegExp(email) })).toContainText('Revoked');
});

test('members_deactivateAndReactivate_roundTrip', async ({ page }) => {
  await openSettings(page, ADMIN_EMAIL, 'Members');
  await page.getByRole('button', { name: 'Deactivate Vera Viewer' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm Deactivation' }).click();
  await expect(page.getByText('User Vera Viewer deactivated successfully')).toBeVisible();
  await expect(page.getByRole('row', { name: /Vera Viewer/ })).toHaveCount(0);

  await page.getByLabel('Show deactivated (1)').check();
  await expect(page.getByRole('row', { name: /Vera Viewer/ })).toContainText('Deactivated');
  await page.getByRole('button', { name: 'Reactivate Vera Viewer' }).click();

  await expect(page.getByText(/User Vera Viewer reactivated/)).toBeVisible();
  await expect(page.getByLabel('Change role for Vera Viewer')).toHaveValue('VIEWER');
});

test('apiTokens_createUseAndRevoke_roundTrip', async ({ page }) => {
  await openSettings(page, ADMIN_EMAIL, 'API tokens');
  await page.getByLabel('Token name').fill('Pipeline');
  await page.getByLabel('Role').selectOption('QA_ENGINEER');
  await page.getByRole('button', { name: 'Create token' }).click();
  const token = await page.getByLabel('API token "Pipeline"').inputValue();
  const callApi = async () => (await anon.get('projects', { headers: { Authorization: `Bearer ${token}` } })).status();
  expect(await callApi()).toBe(200);

  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByLabel('API token "Pipeline"')).toHaveCount(0);
  await page.getByRole('button', { name: 'Revoke token Pipeline' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Revoke' }).click();

  await expect(page.getByRole('row', { name: /Pipeline/ })).toContainText('Revoked');
  expect(await callApi()).toBe(401);
});

test('auditLog_filters_narrowTheList', async ({ page }) => {
  await openSettings(page, ADMIN_EMAIL, 'Audit log');
  await expect(page.getByText('user.reactivated')).toBeVisible();

  await page.getByLabel('Type').selectOption('ApiToken');

  await expect(page.getByText('user.reactivated')).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText('1–2 of 2');
  await expect(page.getByText('api_token.revoked')).toBeVisible();
  await page.getByLabel('To', { exact: true }).fill('2020-01-01');
  await expect(page.getByText('No entries match these filters.')).toBeVisible();
  await page.getByLabel('From').fill('2021-01-01');
  await expect(page.getByRole('alert')).toContainText('The end of the range must be after its start');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByText('user.reactivated')).toBeVisible();
});

test('settings_onPhoneWidth_doesNotOverflowThePage', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSettings(page, ADMIN_EMAIL, 'Members');
  for (const tab of ['Members', 'Invitations', 'API tokens', 'Audit log', 'Security']) {
    await page.getByRole('tab', { name: tab }).click();
    await expect(page.getByRole('tabpanel').getByRole('heading').first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, tab).toBeLessThanOrEqual(0);
  }
});

test('settings_viewer_seesOnlyOwnAccess', async ({ page }) => {
  await openSettings(page, INVITEE_EMAIL, 'API tokens');
  await expect(page.getByText(/Viewers cannot create API tokens/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create token' })).toHaveCount(0);
  await expect(page.getByRole('tab')).toHaveText(['Members', 'API tokens', 'Security']);
});

test('security_changePasswordAndSignOutEverywhere_endSessions', async ({ page }) => {
  await openSettings(page, INVITEE_EMAIL, 'Security');
  const newPassword = 'Another-Passw0rd';
  const change = async (current: string) => {
    await page.getByLabel('Current password').fill(current);
    await page.getByLabel('New password').fill(newPassword);
    await page.getByLabel('Confirm password').fill(newPassword);
    await page.getByRole('button', { name: 'Change password' }).click();
  };

  await change('wrong-password');
  await expect(page.getByRole('alert')).toHaveText('Current password is incorrect');
  await change(PASSWORD);
  await expect(page.getByText('Password changed. All your other sessions were signed out.')).toBeVisible();
  await page.reload(); // this browser continues with its new session
  await expect(page.getByRole('heading', { name: 'Change password' })).toBeVisible();

  await page.getByRole('button', { name: 'Sign out everywhere' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate((key) => localStorage.getItem(key), TOKEN_KEY)).toBeNull();
});
