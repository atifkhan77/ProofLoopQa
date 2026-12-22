import type { Integration } from '@proofloop/prisma';
import { openJiraToken } from './credentials';
import { commonStatusError, deliver, type OutboundRequest, type OutboundResponse, type Transport } from './http-delivery';
import { configError, IntegrationError } from './integration-error';
import type { JiraIssueStatus } from './jira-status';

const MAX_SUMMARY = 255; // Jira limits
const MAX_DESCRIPTION = 32_000;
const ISSUE_KEY = /^[A-Z][A-Z0-9_]*-\d+$/i;

export interface JiraAccess {
  jiraHost: string;
  jiraEmail: string;
  jiraApiToken: string;
}

export interface JiraConfig extends JiraAccess {
  jiraProjectKey: string;
  jiraIssueType: string;
}

export interface JiraDefect {
  bugId: string;
  title: string;
  description: string;
  stepsToReproduce?: string | null;
  severity: string;
}

/** Decrypts the token: call it right before use and do not keep the result. */
export function toJiraConfig(integration: Integration | null): JiraConfig {
  if (!integration?.enabled) throw configError('Jira sync failed. The Jira integration is not enabled for this project.');
  const { jiraHost, jiraEmail, jiraApiToken, jiraProjectKey, jiraIssueType } = integration;
  if (!jiraHost || !jiraEmail || !jiraApiToken || !jiraProjectKey) {
    throw configError('Jira sync failed. The Jira integration is not configured completely.');
  }
  return { jiraHost, jiraEmail, jiraApiToken: openJiraToken(jiraApiToken), jiraProjectKey, jiraIssueType: jiraIssueType || 'Bug' };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const textOf = (value: unknown) => (typeof value === 'string' ? value : null);

const basicAuth = (access: JiraAccess) => Buffer.from(`${access.jiraEmail}:${access.jiraApiToken}`).toString('base64');

/** Jira explains refused fields ("issuetype: Specify a valid issue type"). Credentials are cut out in case the host echoes them. */
function rejectionReason(data: unknown, access: JiraAccess): string {
  if (!isRecord(data)) return '';
  const messages = Array.isArray(data.errorMessages) ? data.errorMessages.filter((m): m is string => typeof m === 'string') : [];
  const fields = isRecord(data.errors) ? Object.entries(data.errors).map(([name, reason]) => `${name}: ${String(reason)}`) : [];
  const reason = [...messages, ...fields].join('; ').replaceAll(basicAuth(access), '********').replaceAll(access.jiraApiToken, '********');
  return reason ? `: ${reason.slice(0, 300)}` : '';
}

function statusError(response: OutboundResponse, access: JiraAccess, missing: string): IntegrationError {
  const { status, data } = response;
  if (status === 401 || status === 403) {
    return new IntegrationError('auth', `Jira refused the credentials (status ${status}). Check the email, the API token and its permissions.`);
  }
  if (status === 404) return new IntegrationError('rejected', missing);
  return commonStatusError(status, 'Jira') ?? new IntegrationError('rejected', `Jira rejected the request (status ${status})${rejectionReason(data, access)}`);
}

async function call(
  access: JiraAccess,
  request: Pick<OutboundRequest, 'method' | 'body'> & { path: string },
  options: { missing: string; repeatable: boolean; transport?: Transport },
): Promise<unknown> {
  const url = `${access.jiraHost.replace(/\/+$/, '')}/rest/api/2/${request.path}`;
  // Checked at use too: rows saved by earlier versions can hold an http address.
  if (!URL.canParse(url) || new URL(url).protocol !== 'https:') {
    throw configError('The Jira host must use https: the API token would be sent unencrypted.');
  }
  const headers = { Authorization: `Basic ${basicAuth(access)}`, 'Content-Type': 'application/json', Accept: 'application/json' };
  const response = await deliver(
    { method: request.method, url, headers, body: request.body },
    { target: 'Jira host', repeatable: options.repeatable, transport: options.transport },
  );
  if (response.status < 200 || response.status >= 300) throw statusError(response, access, options.missing);
  return response.data;
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

export function issueFields(config: Pick<JiraConfig, 'jiraProjectKey' | 'jiraIssueType'>, defect: JiraDefect) {
  const footer = `\n\n*ProofLoop Bug ID:* ${defect.bugId}\n*Severity:* ${defect.severity}`;
  const text = `${defect.description}\n\n*Steps to Reproduce:*\n${defect.stepsToReproduce || 'None provided'}`;
  return {
    project: { key: config.jiraProjectKey },
    summary: oneLine(`[ProofLoop ${defect.bugId}] ${defect.title}`).slice(0, MAX_SUMMARY),
    description: text.slice(0, MAX_DESCRIPTION) + footer,
    issuetype: { name: config.jiraIssueType },
  };
}

export async function createIssue(config: JiraConfig, defect: JiraDefect, transport?: Transport): Promise<string> {
  const data = await call(
    config,
    { method: 'POST', path: 'issue', body: { fields: issueFields(config, defect) } },
    { missing: 'Jira did not find the address for new issues. Check the host.', repeatable: false, transport },
  );
  const key = isRecord(data) ? textOf(data.key) : null;
  if (!key || !ISSUE_KEY.test(key)) throw new IntegrationError('unknown_outcome', 'Jira answered without an issue key. Check the host.');
  return key;
}

function parseIssueStatus(data: unknown): JiraIssueStatus | null {
  const fields = isRecord(data) && isRecord(data.fields) ? data.fields : {};
  const status = isRecord(fields.status) ? fields.status : {};
  const name = textOf(status.name);
  if (!name) return null;
  const category = isRecord(status.statusCategory) ? textOf(status.statusCategory.key) : null;
  const changedAt = Date.parse(textOf(fields.statuscategorychangedate) ?? '');
  return { name: name.slice(0, 100), categoryKey: category ?? '', categoryChangedAt: Number.isNaN(changedAt) ? null : new Date(changedAt) };
}

export async function fetchIssueStatus(config: JiraConfig, issueKey: string, transport?: Transport): Promise<JiraIssueStatus> {
  // Ticket IDs can be typed by hand; anything else would address another part of the Jira API.
  if (!ISSUE_KEY.test(issueKey)) throw new IntegrationError('rejected', 'The ticket ID is not a Jira issue key');
  const data = await call(
    config,
    { method: 'GET', path: `issue/${encodeURIComponent(issueKey)}?fields=status,statuscategorychangedate` },
    { missing: 'Jira has no such issue, or the account may not see it', repeatable: true, transport },
  );
  const status = parseIssueStatus(data);
  if (!status) throw new IntegrationError('rejected', 'Jira answered without an issue status');
  return status;
}

export async function checkProject(access: JiraAccess, projectKey: string, transport?: Transport): Promise<void> {
  await call(
    access,
    { method: 'GET', path: `project/${encodeURIComponent(projectKey)}` },
    { missing: 'Jira has no project with this key, or the account may not see it', repeatable: true, transport },
  );
}
