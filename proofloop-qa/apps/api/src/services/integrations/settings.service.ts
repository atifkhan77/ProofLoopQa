import type { Integration, IntegrationType, Prisma } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { assertSafeUrl, isSsrfError } from '../../utils/ssrf-guard';
import type {
  TestJiraInput,
  UpsertJiraIntegrationInput,
  UpsertSlackIntegrationInput,
} from '../../validations/integration.validation';
import { diffFields, recordAudit } from '../audit.service';
import { openJiraToken, openWebhook, reseal, sealJiraToken, sealWebhook } from './credentials';
import { configError, invalidField, notFound } from './integration-error';
import type { JiraAccess } from './jira-client';

const ENTITY = 'Integration';
const NAMES: Record<IntegrationType, string> = { SLACK: 'Slack Alerts', JIRA: 'Jira 2-Way Sync' };
const VISIBLE_FIELDS = ['enabled', 'channel', 'jiraHost', 'jiraEmail', 'jiraProjectKey', 'jiraIssueType'] as const;

const keyOf = (projectId: string, type: IntegrationType) => ({ projectId_type: { projectId, type } });

export const findIntegration = (projectId: string, type: IntegrationType) =>
  prisma.integration.findUnique({ where: keyOf(projectId, type) });

/** The worker and later requests send data to this host, so it is checked before it is stored. */
async function assertPublicHost(url: string, label: string): Promise<void> {
  try {
    await assertSafeUrl(url);
  } catch (error) {
    throw configError(isSsrfError(error) ? (error as Error).message : `${label} could not be resolved`);
  }
}

/** The row lock keeps "the stored secret belongs to this host" true until the save is committed. */
async function lockIntegration(tx: Prisma.TransactionClient, projectId: string, type: IntegrationType) {
  await tx.$queryRaw`SELECT 1 FROM "Integration" WHERE "projectId" = ${projectId} AND "type"::text = ${type} FOR UPDATE`;
  return tx.integration.findUnique({ where: keyOf(projectId, type) });
}

type Settings = Partial<Pick<Integration, (typeof VISIBLE_FIELDS)[number] | 'webhookUrl' | 'jiraApiToken'>>;

async function save(
  user: AuthUser,
  projectId: string,
  type: IntegrationType,
  buildSettings: (current: Integration | null) => { settings: Settings; credentialReplaced: boolean },
): Promise<Integration> {
  return prisma.$transaction(async (tx) => {
    const current = await lockIntegration(tx, projectId, type);
    const { settings, credentialReplaced } = buildSettings(current);
    const saved = await tx.integration.upsert({
      where: keyOf(projectId, type),
      update: settings,
      create: { projectId, type, name: NAMES[type], ...settings },
    });
    const changes = diffFields<Record<string, unknown>>(current ?? {}, saved, VISIBLE_FIELDS);
    if (current && !credentialReplaced && Object.keys(changes).length === 0) return saved;
    await recordAudit(
      user,
      {
        action: current ? 'integration.updated' : 'integration.created',
        entityType: ENTITY,
        entityId: saved.id,
        projectId,
        details: { type, credentialReplaced, changes },
      },
      tx,
    );
    return saved;
  });
}

export async function saveSlack(user: AuthUser, projectId: string, data: UpsertSlackIntegrationInput): Promise<Integration> {
  const { webhookUrl } = data;
  if (webhookUrl) await assertPublicHost(webhookUrl, 'Webhook host');
  return save(user, projectId, 'SLACK', (current) => {
    if (!webhookUrl && !current?.webhookUrl) throw invalidField('webhookUrl', 'URL is required');
    const sealed = webhookUrl ? sealWebhook(webhookUrl) : reseal(current!.webhookUrl!, sealWebhook);
    return {
      settings: { enabled: data.enabled, webhookUrl: sealed, channel: data.channel || null },
      credentialReplaced: !!webhookUrl,
    };
  });
}

const originOf = (url: string | null) => (url && URL.canParse(url) ? new URL(url).origin : null);

/**
 * A stored token may only go to the host it was entered for. Otherwise anyone who may edit the
 * settings could point the host at their own server and read the token there.
 */
function requireSameHost(current: Integration, jiraHost: string): void {
  if (originOf(current.jiraHost) !== originOf(jiraHost)) {
    throw invalidField('jiraApiToken', 'Enter the API token again: the Jira host was changed');
  }
}

export async function saveJira(user: AuthUser, projectId: string, data: UpsertJiraIntegrationInput): Promise<Integration> {
  const { jiraApiToken, ...visible } = data;
  await assertPublicHost(data.jiraHost, 'Jira host');
  return save(user, projectId, 'JIRA', (current) => {
    if (jiraApiToken) return { settings: { ...visible, jiraApiToken: sealJiraToken(jiraApiToken) }, credentialReplaced: true };
    if (!current?.jiraApiToken) throw invalidField('jiraApiToken', 'Jira API Token is required');
    requireSameHost(current, data.jiraHost);
    return { settings: { ...visible, jiraApiToken: reseal(current.jiraApiToken, sealJiraToken) }, credentialReplaced: false };
  });
}

export async function setEnabled(user: AuthUser, projectId: string, type: IntegrationType, enabled: boolean): Promise<Integration> {
  return prisma.$transaction(async (tx) => {
    const current = await lockIntegration(tx, projectId, type);
    if (!current) throw notFound('Integration');
    if (current.enabled === enabled) return current;
    const saved = await tx.integration.update({ where: { id: current.id }, data: { enabled } });
    const action = enabled ? 'integration.enabled' : 'integration.disabled';
    await recordAudit(user, { action, entityType: ENTITY, entityId: current.id, projectId, details: { type } }, tx);
    return saved;
  });
}

export async function deleteIntegration(user: AuthUser, projectId: string, type: IntegrationType): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const current = await lockIntegration(tx, projectId, type);
    if (!current) throw notFound('Integration');
    await tx.integration.delete({ where: { id: current.id } });
    await recordAudit(user, { action: 'integration.deleted', entityType: ENTITY, entityId: current.id, projectId, details: { type } }, tx);
  });
}

export async function storedWebhook(projectId: string): Promise<string> {
  const integration = await findIntegration(projectId, 'SLACK');
  if (!integration?.webhookUrl) throw invalidField('webhookUrl', 'URL is required');
  return openWebhook(integration.webhookUrl);
}

/** Credentials for a connection test: the values of the form, with the stored token when it was left blank. */
export async function storedJiraAccess(projectId: string, data: TestJiraInput): Promise<JiraAccess> {
  const integration = await findIntegration(projectId, 'JIRA');
  if (!integration?.jiraApiToken) throw invalidField('jiraApiToken', 'Jira API Token is required');
  requireSameHost(integration, data.jiraHost);
  return { jiraHost: data.jiraHost, jiraEmail: data.jiraEmail, jiraApiToken: openJiraToken(integration.jiraApiToken) };
}
