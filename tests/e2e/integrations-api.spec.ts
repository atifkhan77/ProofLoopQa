import http from 'node:http';
import { expect, request, test, type APIRequestContext } from '@playwright/test';
import { prisma, type Role } from '@proofloop/prisma';
import { decryptSecret, encryptSecret, isEncrypted, VAULT_CONTEXT } from '@proofloop/shared';
import { API_ORIGIN, TARGET_PORT } from './helpers/env';

/**
 * Module 14 Integrations over HTTP: credentials at rest, keeping stored secrets, toggle, delete,
 * tests with stored credentials, delivery to a local webhook, RBAC, tenancy, audit.
 * Jira needs https, so its calls are covered in integrations-jira-sync.spec.ts and the unit tests.
 */

const API = `${API_ORIGIN}/api/`;
const runId = Date.now();
const ORG_PREFIX = `E2E Integrations ${runId}`;
// Dummy values; an IP literal needs no DNS, and nothing is sent to it unless a test says so.
const JIRA_HOST = 'https://93.184.215.14';
const JIRA_TOKEN = 'test-fake-jira-token-12345';
const HOOK_PATH = '/services/T0000/B0000/test-fake-webhook';
const HOOK = `http://127.0.0.1:${TARGET_PORT}${HOOK_PATH}`;
const jira = { enabled: true, jiraHost: JIRA_HOST, jiraEmail: 'bot@example.com', jiraApiToken: JIRA_TOKEN, jiraProjectKey: 'PROJ', jiraIssueType: 'Bug' };

test.describe.configure({ mode: 'serial' });

let anon: APIRequestContext;
let admin: APIRequestContext;
let engineer: APIRequestContext;
let viewer: APIRequestContext;
let other: APIRequestContext;
let orgId: string;
let projectId: string;
let slackServer: http.Server;
/** Answers for the next requests, in order; 200 when empty. */
let answers: Array<{ status: number; headers?: Record<string, string> }> = [];
let deliveries: Array<{ path: string; body: { text: string; blocks?: Array<{ text: { text: string } }> } }> = [];

async function register(tag: string) {
  const res = await anon.post('auth/register', {
    data: { email: `e2e-integrations-${tag}-${runId}@example.com`, password: 'Passw0rd!', firstName: 'I', lastName: tag, organizationName: `${ORG_PREFIX} ${tag}` },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { token: string; user: { id: string; organizationId: string } };
}
const client = (token: string) => request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });

async function member(role: Role) {
  const account = await register(role.toLowerCase());
  await prisma.user.update({ where: { id: account.user.id }, data: { role, organizationId: orgId } });
  return client(account.token);
}

const stored = (type: 'SLACK' | 'JIRA') => prisma.integration.findUniqueOrThrow({ where: { projectId_type: { projectId, type } } });
const path = (suffix = '') => `projects/${projectId}/integrations${suffix}`;

test.beforeAll(async () => {
  anon = await request.newContext({ baseURL: API });
  const account = await register('admin');
  orgId = account.user.organizationId;
  admin = await client(account.token);
  engineer = await member('QA_ENGINEER');
  viewer = await member('VIEWER');
  other = await client((await register('other')).token);
  projectId = (await (await admin.post('projects', { data: { name: 'Integrations' } })).json()).id;

  slackServer = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      deliveries.push({ path: req.url ?? '', body: JSON.parse(body) });
      const answer = answers.shift() ?? { status: 200 };
      res.writeHead(answer.status, answer.headers);
      res.end('ok');
    });
  });
  await new Promise<void>((resolve) => slackServer.listen(TARGET_PORT, '127.0.0.1', resolve));
});

test.beforeEach(() => {
  answers = [];
  deliveries = [];
});

test.afterAll(async () => {
  await Promise.all([anon, admin, engineer, viewer, other].map((c) => c?.dispose()));
  const orgs = { name: { startsWith: ORG_PREFIX } };
  await prisma.defect.deleteMany({ where: { project: { organization: orgs } } });
  await prisma.organization.deleteMany({ where: orgs });
  await prisma.$disconnect();
  await new Promise<void>((resolve) => slackServer.close(() => resolve()));
});

test('saveCredentials_databaseHoldsCiphertextOnly', async () => {
  // Act
  const slackRes = await admin.put(path('/slack'), { data: { enabled: true, webhookUrl: HOOK, channel: '#qa' } });
  const jiraRes = await admin.put(path('/jira'), { data: jira });

  // Assert
  expect(slackRes.status()).toBe(200);
  expect(jiraRes.status()).toBe(200);
  const [slackRow, jiraRow] = [await stored('SLACK'), await stored('JIRA')];
  expect(isEncrypted(slackRow.webhookUrl)).toBe(true);
  expect(isEncrypted(jiraRow.jiraApiToken)).toBe(true);
  expect(decryptSecret(slackRow.webhookUrl!, VAULT_CONTEXT.slackWebhook)).toBe(HOOK);
  expect(decryptSecret(jiraRow.jiraApiToken!, VAULT_CONTEXT.jiraToken)).toBe(JIRA_TOKEN);
});

test('responses_showWebhookToManagersOnly_neverCiphertext', async () => {
  // Act
  const put = await admin.put(path('/slack'), { data: { enabled: true, webhookUrl: HOOK, channel: '#qa' } });
  const texts = await Promise.all([put, await admin.get(path()), await engineer.get(path()), await viewer.get(path())].map((res) => res.text()));

  // Assert
  expect(JSON.parse(texts[0]).webhookUrl).toBe(HOOK);
  expect(texts[1]).toContain(HOOK_PATH);
  expect(texts[2]).not.toContain(HOOK_PATH);
  expect(texts[3]).not.toContain(HOOK_PATH);
  for (const text of texts) {
    expect(text).not.toContain('enc:v1:');
    expect(text).not.toContain(JIRA_TOKEN);
  }
});

test('blankSecretOnUpdate_keepsStoredOne', async () => {
  // Act
  const slackRes = await admin.put(path('/slack'), { data: { enabled: true, webhookUrl: '', channel: '#other' } });
  const jiraRes = await admin.put(path('/jira'), { data: { ...jira, jiraApiToken: '', jiraProjectKey: 'NEXT' } });

  // Assert
  expect([slackRes.status(), jiraRes.status()]).toEqual([200, 200]);
  const [slackRow, jiraRow] = [await stored('SLACK'), await stored('JIRA')];
  expect(slackRow.channel).toBe('#other');
  expect(jiraRow.jiraProjectKey).toBe('NEXT');
  expect(decryptSecret(slackRow.webhookUrl!, VAULT_CONTEXT.slackWebhook)).toBe(HOOK);
  expect(decryptSecret(jiraRow.jiraApiToken!, VAULT_CONTEXT.jiraToken)).toBe(JIRA_TOKEN);
});

test('blankTokenWithOtherHost_isRefused_inSaveAndTest', async () => {
  // Arrange: a stored token must not be sent to a host chosen later
  const moved = { ...jira, jiraHost: 'https://93.184.215.15', jiraApiToken: '' };

  // Act
  const save = await admin.put(path('/jira'), { data: moved });
  const check = await admin.post(path('/jira/test'), { data: moved });

  // Assert
  for (const res of [save, check]) {
    expect(res.status()).toBe(400);
    expect((await res.json()).details.jiraApiToken[0]).toMatch(/again/);
  }
  expect((await stored('JIRA')).jiraHost).toBe(JIRA_HOST);
});

test('jiraHost_httpPrivateOrWithCredentials_isRefused', async () => {
  // Act
  const http = await admin.put(path('/jira'), { data: { ...jira, jiraHost: 'http://93.184.215.14' } });
  const metadata = await admin.put(path('/jira'), { data: { ...jira, jiraHost: 'https://169.254.169.254' } });
  const userInfo = await admin.put(path('/jira'), { data: { ...jira, jiraHost: 'https://user:pw@93.184.215.14' } });

  // Assert
  expect([http.status(), metadata.status(), userInfo.status()]).toEqual([400, 400, 400]);
  expect((await http.json()).details.jiraHost[0]).toMatch(/HTTPS/);
  expect((await metadata.json()).error).toMatch(/SSRF Blocked/);
  expect((await stored('JIRA')).jiraHost).toBe(JIRA_HOST);
});

test('testSlack_withStoredWebhook_deliversMessage', async () => {
  // Act
  const res = await admin.post(path('/slack/test'), { data: {} });

  // Assert
  expect(res.status()).toBe(200);
  expect(deliveries).toHaveLength(1);
  expect(deliveries[0].path).toBe(HOOK_PATH);
});

test('legacyPlaintextWebhook_stillDelivers_andIsEncryptedByNextSave', async () => {
  // Arrange
  await prisma.integration.update({ where: { projectId_type: { projectId, type: 'SLACK' } }, data: { webhookUrl: HOOK } });

  // Act
  const delivered = await admin.post(path('/slack/test'), { data: {} });
  await admin.put(path('/slack'), { data: { enabled: true, webhookUrl: '' } });

  // Assert
  expect(delivered.status()).toBe(200);
  const row = await stored('SLACK');
  expect(isEncrypted(row.webhookUrl)).toBe(true);
  expect(decryptSecret(row.webhookUrl!, VAULT_CONTEXT.slackWebhook)).toBe(HOOK);
});

test('slackDelivery_retriesAfter429And500_thenSucceeds', async () => {
  // Arrange
  answers = [{ status: 429, headers: { 'retry-after': '1' } }, { status: 500 }];
  const start = Date.now();

  // Act
  const res = await admin.post(path('/slack/test'), { data: {} });

  // Assert
  expect(res.status()).toBe(200);
  expect(deliveries).toHaveLength(3);
  expect(Date.now() - start).toBeGreaterThanOrEqual(1000);
});

test('slackFailure_answers400WithoutWebhookInMessage', async () => {
  // Arrange: also covers that a redirect is not followed
  answers = [{ status: 404 }, { status: 302, headers: { location: '/elsewhere' } }];

  // Act
  const missing = await admin.post(path('/slack/test'), { data: {} });
  const redirected = await admin.post(path('/slack/test'), { data: {} });

  // Assert
  expect([missing.status(), redirected.status()]).toEqual([400, 400]);
  expect(await missing.text()).not.toContain('test-fake-webhook');
  expect(deliveries.map((d) => d.path)).toEqual([HOOK_PATH, HOOK_PATH]);
});

test('undecryptableWebhook_isReportedAndReplaceable', async () => {
  // Arrange: a value of another field cannot be opened, like after a change of the vault key
  const foreign = encryptSecret(HOOK, VAULT_CONTEXT.jiraToken);
  await prisma.integration.update({ where: { projectId_type: { projectId, type: 'SLACK' } }, data: { webhookUrl: foreign } });

  // Act
  const list = await admin.get(path());
  const check = await admin.post(path('/slack/test'), { data: {} });
  const replaced = await admin.put(path('/slack'), { data: { enabled: true, webhookUrl: HOOK } });

  // Assert
  expect(list.status()).toBe(200);
  expect(await list.text()).not.toContain('enc:v1:');
  expect((await check.json()).error).toMatch(/Enter it again/);
  expect(replaced.status()).toBe(200);
});

test('disable_keepsCredentials_andStopsJiraSync', async () => {
  // Act
  const off = await admin.patch(path('/jira'), { data: { enabled: false } });
  const sync = await admin.post(path('/jira/sync'), { data: {} });

  // Assert
  expect(off.status()).toBe(200);
  expect(await off.json()).toMatchObject({ enabled: false, hasJiraApiToken: true, jiraApiToken: '********' });
  expect(sync.status()).toBe(400);
  expect((await sync.json()).error).toMatch(/not enabled/);
});

test('criticalDefect_alertEscapesSlackMarkup', async () => {
  // Act: Jira is disabled here, so only Slack is notified
  const res = await admin.post(`projects/${projectId}/defects`, { data: { title: '<!channel> a & b', description: 'x', severity: 'CRITICAL' } });

  // Assert
  expect(res.status()).toBe(201);
  await expect.poll(() => deliveries.length).toBe(1);
  expect(deliveries[0].body.text).toContain('&lt;!channel&gt; a &amp; b');
  expect(JSON.stringify(deliveries[0].body)).not.toContain('<!channel>');
});

test('syncDefects_listsByLink_andReportsUnusableTicketId', async () => {
  // Arrange
  const linked = await (await admin.post(`projects/${projectId}/defects`, { data: { title: 'Linked', description: 'x', severity: 'LOW', jiraTicketId: '../../myself' } })).json();
  await admin.patch(path('/jira'), { data: { enabled: true } });

  // Act
  const withIssue = await viewer.get(path('/jira/defects?linked=true'));
  const withoutIssue = await viewer.get(path('/jira/defects?linked=false'));
  const batch = await engineer.post(path('/jira/sync'), { data: { applyStatus: true } });
  const single = await engineer.post(`projects/${projectId}/defects/${linked.id}/jira-sync`);

  // Assert
  expect((await withIssue.json()).map((d: { id: string }) => d.id)).toEqual([linked.id]);
  expect(withoutIssue.headers()['x-total-count']).toBe('1');
  expect(await batch.json()).toMatchObject({ nextCursor: null, stoppedReason: null, results: [{ outcome: 'failed', error: expect.stringMatching(/not a Jira issue key/) }] });
  expect(single.status()).toBe(400);
});

test('roles_viewerReadsOnly_engineerSyncsButDoesNotManage', async () => {
  // Act
  const viewerCalls = await Promise.all([
    viewer.put(path('/jira'), { data: jira }),
    viewer.patch(path('/jira'), { data: { enabled: false } }),
    viewer.delete(path('/jira')),
    viewer.post(path('/slack/test'), { data: {} }),
    viewer.post(path('/jira/sync'), { data: {} }),
  ]);
  const engineerCalls = await Promise.all([engineer.patch(path('/jira'), { data: { enabled: false } }), engineer.delete(path('/slack'))]);

  // Assert
  expect(viewerCalls.map((r) => r.status())).toEqual([403, 403, 403, 403, 403]);
  expect(engineerCalls.map((r) => r.status())).toEqual([403, 403]);
});

test('otherOrganization_getsNotFound', async () => {
  // Act
  const calls = await Promise.all([
    other.get(path()),
    other.put(path('/slack'), { data: { webhookUrl: HOOK } }),
    other.patch(path('/jira'), { data: { enabled: false } }),
    other.delete(path('/jira')),
    other.post(path('/slack/test'), { data: {} }),
    other.post(path('/jira/test'), { data: { ...jira, jiraApiToken: '' } }),
    other.post(path('/jira/sync'), { data: {} }),
    other.get(path('/jira/defects')),
  ]);

  // Assert
  expect(calls.map((r) => r.status())).toEqual(Array(8).fill(404));
  expect(deliveries).toHaveLength(0);
});

test('invalidInput_isRejected', async () => {
  // Act
  const calls = await Promise.all([
    admin.put(path('/slack'), { data: { webhookUrl: 'nonsense' } }),
    admin.put(path('/jira'), { data: { ...jira, jiraEmail: 'nobody' } }),
    admin.patch(path('/jira'), { data: {} }),
    admin.patch(path('/teams'), { data: { enabled: true } }),
    admin.post(path('/jira/sync'), { data: { cursor: 'x' } }),
  ]);

  // Assert
  expect(calls.map((r) => r.status())).toEqual([400, 400, 400, 400, 400]);
});

test('delete_removesRow_andBlankSecretIsThenRequired', async () => {
  // Act
  const first = await admin.delete(path('/slack'));
  const second = await admin.delete(path('/slack'));
  const blank = await admin.put(path('/slack'), { data: { webhookUrl: '' } });

  // Assert
  expect([first.status(), second.status(), blank.status()]).toEqual([204, 404, 400]);
  expect((await blank.json()).details.webhookUrl).toEqual(['URL is required']);
  expect(await prisma.integration.count({ where: { projectId, type: 'SLACK' } })).toBe(0);
});

test('auditTrail_coversEveryChange_withoutSecrets', async () => {
  // Act
  const entries = await prisma.auditLog.findMany({ where: { projectId, entityType: 'Integration' } });

  // Assert
  const actions = new Set(entries.map((entry) => entry.action));
  expect([...actions].sort()).toEqual(['integration.created', 'integration.deleted', 'integration.disabled', 'integration.enabled', 'integration.updated']);
  const text = JSON.stringify(entries);
  for (const secret of [JIRA_TOKEN, HOOK_PATH, 'enc:v1:']) expect(text).not.toContain(secret);
});
