import type { Integration } from '@proofloop/prisma';
import { encryptSecret, isEncrypted, VAULT_CONTEXT } from '@proofloop/shared';
import { describe, expect, it, vi } from 'vitest';
import { sendSlackWebhook, testJiraConnection } from '../src/services/integration.service';
import { reseal, sealWebhook, toIntegrationView } from '../src/services/integrations/credentials';
import { deliver, parseRetryAfter, retryDelay, type OutboundRequest, type OutboundResponse } from '../src/services/integrations/http-delivery';
import { createIssue, fetchIssueStatus, issueFields, toJiraConfig } from '../src/services/integrations/jira-client';
import { decideStatus, mappedStatus, workflowPath, type JiraIssueStatus } from '../src/services/integrations/jira-status';
import { criticalDefectMessage, escapeSlackText } from '../src/services/integrations/slack-message';
import { testJiraSchema, upsertJiraIntegrationSchema, upsertSlackIntegrationSchema } from '../src/validations/integration.validation';

const TOKEN = 'test-fake-jira-token';
const HOOK = 'https://hooks.slack.com/services/T0/B0/test-fake';
const config = { jiraHost: 'https://jira.example.com', jiraEmail: 'bot@example.com', jiraApiToken: TOKEN, jiraProjectKey: 'PROJ', jiraIssueType: 'Bug' };
const defect = { bugId: 'BUG-001', title: 'Login fails', description: 'No access', severity: 'HIGH' };
const networkError = (code: string) => Object.assign(new Error(`failure at ${HOOK} with ${TOKEN}`), { code });

/** Transport that plays back answers and keeps the requests. */
function fakeTransport(...answers: Array<OutboundResponse | Error>) {
  const requests: OutboundRequest[] = [];
  const transport = async (request: OutboundRequest) => {
    requests.push(request);
    const answer = answers[Math.min(requests.length, answers.length) - 1];
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { transport, requests };
}
const answer = (status: number, data: unknown = null, retryAfter?: string): OutboundResponse => ({ status, data, retryAfter });

describe('deliver', () => {
  const request: OutboundRequest = { method: 'POST', url: 'https://example.com' };
  const run = async (answers: Array<OutboundResponse | Error>, repeatable = true) => {
    const fake = fakeTransport(...answers);
    const waits: number[] = [];
    const sleep = async (ms: number) => void waits.push(ms);
    const result = await deliver(request, { target: 'Host', repeatable, transport: fake.transport, sleep, random: () => 0.5, now: () => 0 }).catch((e: Error) => e);
    return { result, waits, attempts: fake.requests.length };
  };

  it('serverErrorThenSuccess_isRetriedWithJitter', async () => {
    const { result, waits } = await run([answer(500), answer(502), answer(200)]);
    expect(result).toMatchObject({ status: 200 });
    expect(waits).toEqual([250, 500]);
  });

  it('permanentServerError_stopsAfterThreeAttempts', async () => {
    const { result, attempts } = await run([answer(500)]);
    expect(result).toMatchObject({ status: 500 });
    expect(attempts).toBe(3);
  });

  it('retryAfterSeconds_isNeverUndercut', async () => {
    const { waits } = await run([answer(429, null, '2'), answer(200)]);
    expect(waits[0]).toBeGreaterThanOrEqual(2000);
  });

  it('retryAfterLongerThanBudget_givesUpAtOnce', async () => {
    const { result, attempts, waits } = await run([answer(429, null, '120')]);
    expect(result).toMatchObject({ status: 429 });
    expect([attempts, waits]).toEqual([1, []]);
  });

  it('clientError_isNotRetried', async () => {
    expect((await run([answer(400)])).attempts).toBe(1);
  });

  it.each([
    ['500 may have been processed', answer(500), 1],
    ['503 was not processed', answer(503), 3],
    ['reset may have been processed', networkError('ECONNRESET'), 1],
    ['refused was not sent', networkError('ECONNREFUSED'), 3],
  ])('unrepeatableWrite_%s', async (_name, first, attempts) => {
    expect((await run([first], false)).attempts).toBe(attempts);
  });

  it('timeout_isNotRetried_messageHasNoSecret', async () => {
    const { result, attempts } = await run([networkError('ECONNABORTED')]);
    expect(attempts).toBe(1);
    expect(result).toMatchObject({ kind: 'unavailable', message: 'Host did not answer in time' });
  });

  it('timeoutOfWrite_reportsUnknownOutcome', async () => {
    expect((await run([networkError('ECONNABORTED')], false)).result).toMatchObject({ kind: 'unknown_outcome' });
  });
});

describe('retry timing', () => {
  it('parseRetryAfter_secondsDateAndGarbage', () => {
    expect(parseRetryAfter('7', 0)).toBe(7000);
    expect(parseRetryAfter('Thu, 01 Jan 1970 00:00:10 GMT', 4000)).toBe(6000);
    expect(parseRetryAfter('Thu, 01 Jan 1970 00:00:01 GMT', 4000)).toBe(0);
    expect(parseRetryAfter('soon', 0)).toBeNull();
    expect(parseRetryAfter(undefined, 0)).toBeNull();
  });

  it('retryDelay_growsAndIsCapped', () => {
    expect([1, 2, 3, 10].map((n) => retryDelay(n, null, () => 1))).toEqual([500, 1000, 2000, 5000]);
  });
});

describe('Slack', () => {
  it('encryptedWebhook_isDecryptedForDelivery', async () => {
    const { transport, requests } = fakeTransport(answer(200));
    const result = await sendSlackWebhook(encryptSecret(HOOK, VAULT_CONTEXT.slackWebhook), { text: 'x' }, transport);
    expect(result).toEqual({ success: true });
    expect(requests[0].url).toBe(HOOK);
  });

  it('legacyPlaintextWebhook_stillWorks', async () => {
    const { transport, requests } = fakeTransport(answer(200));
    await sendSlackWebhook(HOOK, { text: 'x' }, transport);
    expect(requests[0].url).toBe(HOOK);
  });

  it('ciphertextOfAnotherField_isRefusedWithoutRequest', async () => {
    const { transport, requests } = fakeTransport(answer(200));
    const result = await sendSlackWebhook(encryptSecret(HOOK, VAULT_CONTEXT.jiraToken), { text: 'x' }, transport);
    expect(result.error).toMatch(/can no longer be decrypted/);
    expect(requests).toHaveLength(0);
  });

  it('failure_messageDoesNotContainWebhook', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const failure of [answer(404, HOOK), networkError('ECONNABORTED'), new Error(HOOK)]) {
      const result = await sendSlackWebhook(HOOK, { text: 'x' }, fakeTransport(failure).transport);
      expect(result.success).toBe(false);
      expect(result.error).not.toContain('test-fake');
    }
    vi.restoreAllMocks();
  });

  it('userText_cannotInjectMarkup', () => {
    const message = criticalDefectMessage({ bugId: 'BUG-1', title: '<!channel> a & b\n*x*', reporterName: '<@U1>', projectName: 'P' });
    expect(JSON.stringify(message)).not.toMatch(/<[!@]/);
    expect(message.text).toContain('&lt;!channel&gt; a &amp; b *x*');
    expect(escapeSlackText('&lt;')).toBe('&amp;lt;');
  });

  it('longTitle_isCutBeforeEscaping', () => {
    const { text } = criticalDefectMessage({ bugId: 'B', title: '<'.repeat(400), reporterName: 'r', projectName: 'p' });
    expect(text.endsWith('&lt;…')).toBe(true);
  });
});

describe('Jira client', () => {
  it('createIssue_sendsBasicAuthAndReturnsKey', async () => {
    const { transport, requests } = fakeTransport(answer(201, { key: 'PROJ-7' }));
    const key = await createIssue({ ...config, jiraHost: 'https://jira.example.com/ctx/' }, defect, transport);
    expect(key).toBe('PROJ-7');
    expect(requests[0].url).toBe('https://jira.example.com/ctx/rest/api/2/issue');
    expect(requests[0].headers?.Authorization).toBe(`Basic ${Buffer.from(`bot@example.com:${TOKEN}`).toString('base64')}`);
  });

  it('httpHost_isRefusedBeforeAnyRequest', async () => {
    const { transport, requests } = fakeTransport(answer(200));
    const result = await testJiraConnection({ ...config, jiraHost: 'http://jira.example.com' }, transport);
    expect(result.error).toMatch(/must use https/);
    expect(requests).toHaveLength(0);
  });

  it('rejection_showsJiraReasonWithoutEchoedCredentials', async () => {
    const basic = Buffer.from(`bot@example.com:${TOKEN}`).toString('base64');
    const { transport } = fakeTransport(answer(400, { errorMessages: [`got ${basic} ${TOKEN}`], errors: { issuetype: 'Specify a valid issue type' } }));
    const error = (await createIssue(config, defect, transport).catch((e: Error) => e)) as Error;
    expect(error.message).toContain('issuetype: Specify a valid issue type');
    expect(error.message).not.toContain(TOKEN);
    expect(error.message).not.toContain(basic);
  });

  it.each([[401, 'auth'], [404, 'rejected'], [302, 'config']])('status%i_isKind_%s', async (status, kind) => {
    await expect(fetchIssueStatus(config, 'PROJ-1', fakeTransport(answer(status)).transport)).rejects.toMatchObject({ kind });
  });

  it('fetchIssueStatus_readsCategoryAndDate', async () => {
    const fields = { status: { name: 'Ready', statusCategory: { key: 'done' } }, statuscategorychangedate: '2026-01-02T10:00:00.000+0100' };
    const status = await fetchIssueStatus(config, 'PROJ-1', fakeTransport(answer(200, { fields })).transport);
    expect(status).toEqual({ name: 'Ready', categoryKey: 'done', categoryChangedAt: new Date('2026-01-02T09:00:00Z') });
  });

  it.each(['../../myself', 'https://x/PROJ-1', '', 'PROJ-1?x=1'])('ticketId_%s_isNotRequested', async (ticket) => {
    const { transport, requests } = fakeTransport(answer(200));
    await expect(fetchIssueStatus(config, ticket, transport)).rejects.toMatchObject({ kind: 'rejected' });
    expect(requests).toHaveLength(0);
  });

  it('issueFields_respectJiraLimits', () => {
    const fields = issueFields(config, { ...defect, title: `a\nb${'x'.repeat(400)}`, description: 'd'.repeat(40_000) });
    expect(fields.summary).toHaveLength(255);
    expect(fields.summary).not.toContain('\n');
    expect(fields.description.length).toBeLessThan(32_767);
    expect(fields.description).toContain('BUG-001');
  });
});

describe('Jira status mapping', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute));
  const remote = (categoryKey: string, minute: number | null): JiraIssueStatus => ({ name: 'X', categoryKey, categoryChangedAt: minute === null ? null : at(minute) });
  const local = (status: string, minute = 0, lastSynced: number | null = null) => ({ status, statusChangedAt: at(minute), lastSyncedAt: lastSynced === null ? null : at(lastSynced) });

  it.each([
    ['OPEN', 'new', 'OPEN'],
    ['OPEN', 'indeterminate', 'IN_PROGRESS'],
    ['IN_REVIEW', 'indeterminate', 'IN_REVIEW'],
    ['OPEN', 'done', 'CLOSED'],
    ['OPEN', 'undefined', null],
    ['OPEN', 'constructor', null],
  ])('%s_withCategory_%s_mapsTo_%s', (current, category, expected) => {
    expect(mappedStatus(current, category)).toBe(expected);
  });

  it('workflowPath_takesAllowedStepsOnly', () => {
    expect(workflowPath('OPEN', 'CLOSED')).toEqual(['CLOSED']);
    expect(workflowPath('CLOSED', 'IN_PROGRESS')).toEqual(['OPEN', 'IN_PROGRESS']);
    expect(workflowPath('IN_REVIEW', 'OPEN')).toEqual(['IN_PROGRESS', 'OPEN']);
    expect(workflowPath('LEGACY', 'OPEN')).toEqual([]);
  });

  it('notRequested_reportsDifferenceOnly', () => {
    expect(decideStatus(local('OPEN'), remote('done', 5), false)).toEqual({ outcome: 'different', path: [] });
  });

  it('jiraNewer_isApplied_localNewer_isKept', () => {
    expect(decideStatus(local('OPEN', 1), remote('done', 5), true)).toEqual({ outcome: 'applied', path: ['CLOSED'] });
    expect(decideStatus(local('OPEN', 9), remote('done', 5), true)).toEqual({ outcome: 'local_newer', path: [] });
  });

  it('noDateFromJira_fallsBackToLastSync', () => {
    expect(decideStatus(local('OPEN', 1, 3), remote('done', null), true).outcome).toBe('applied');
    expect(decideStatus(local('OPEN', 4, 3), remote('done', null), true).outcome).toBe('local_newer');
    expect(decideStatus(local('OPEN', 4), remote('done', null), true).outcome).toBe('local_newer');
  });
});

describe('credentials and validation', () => {
  const row = { enabled: true, webhookUrl: sealWebhook(HOOK), jiraHost: 'https://j.example.com', jiraEmail: 'a@b.c', jiraApiToken: TOKEN, jiraProjectKey: 'P', jiraIssueType: null } as Integration;

  it('view_neverContainsCiphertextOrToken', () => {
    const manager = toIntegrationView(row, true);
    const reader = toIntegrationView(row, false);
    expect(manager.webhookUrl).toBe(HOOK);
    expect(reader).toMatchObject({ webhookUrl: '********', jiraApiToken: '********', hasWebhookUrl: true });
    expect(JSON.stringify([manager, reader])).not.toContain('enc:v1:');
    expect(JSON.stringify([manager, reader])).not.toContain(TOKEN);
  });

  it('unreadableWebhook_isMaskedInsteadOfFailing', () => {
    expect(toIntegrationView({ ...row, webhookUrl: 'enc:v1:broken' }, true).webhookUrl).toBe('********');
  });

  it('reseal_encryptsLegacyPlaintextOnly', () => {
    const sealed = sealWebhook(HOOK);
    expect(reseal(sealed, sealWebhook)).toBe(sealed);
    expect(isEncrypted(reseal(HOOK, sealWebhook))).toBe(true);
  });

  it('toJiraConfig_acceptsLegacyToken_refusesDisabled', () => {
    expect(toJiraConfig(row)).toMatchObject({ jiraApiToken: TOKEN, jiraIssueType: 'Bug' });
    expect(() => toJiraConfig({ ...row, enabled: false })).toThrow(/not enabled/);
    expect(() => toJiraConfig(null)).toThrow(/not enabled/);
  });

  it.each(['http://jira.example.com', 'https://user:pw@jira.example.com', 'ftp://x', 'text'])('jiraHost_%s_isInvalid', (jiraHost) => {
    expect(testJiraSchema.safeParse({ ...config, jiraHost }).success).toBe(false);
  });

  it('blankOrMaskedSecret_meansKeep', () => {
    for (const secret of ['', '  ', '********', null, undefined]) {
      expect(upsertJiraIntegrationSchema.parse({ ...config, jiraApiToken: secret }).jiraApiToken).toBeUndefined();
      expect(upsertSlackIntegrationSchema.parse({ webhookUrl: secret }).webhookUrl).toBeUndefined();
    }
    expect(upsertSlackIntegrationSchema.safeParse({ webhookUrl: 'nonsense' }).success).toBe(false);
  });

  it('jiraHost_isNormalized', () => {
    expect(testJiraSchema.parse({ ...config, jiraHost: 'https://J.example.com/jira/?x=1#y' }).jiraHost).toBe('https://j.example.com/jira');
  });
});
