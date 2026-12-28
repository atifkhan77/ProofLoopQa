import type { Integration } from '@proofloop/prisma';
import { decryptSecret, encryptSecret, isEncrypted, VAULT_CONTEXT } from '@proofloop/shared';
import { REDACTED } from '../../utils/redact';
import { configError } from './integration-error';

export const sealWebhook = (url: string) => encryptSecret(url, VAULT_CONTEXT.slackWebhook);
export const sealJiraToken = (token: string) => encryptSecret(token, VAULT_CONTEXT.jiraToken);

/** Rows written before encryption existed hold plaintext: encrypted the next time they are saved. */
export const reseal = (stored: string, seal: (value: string) => string) => (isEncrypted(stored) ? stored : seal(stored));

function open(stored: string, context: string, label: string): string {
  try {
    return decryptSecret(stored, context);
  } catch {
    // Not the original error: it says nothing useful to the user (the vault key was changed).
    throw configError(`The stored ${label} can no longer be decrypted. Enter it again.`);
  }
}

export const openWebhook = (stored: string) => open(stored, VAULT_CONTEXT.slackWebhook, 'Slack webhook URL');
export const openJiraToken = (stored: string) => open(stored, VAULT_CONTEXT.jiraToken, 'Jira API token');

function visibleWebhook(stored: string | null, canManage: boolean): string | null {
  if (!stored) return stored;
  if (!canManage) return REDACTED;
  try {
    return openWebhook(stored);
  } catch {
    return REDACTED; // unreadable: managers can still replace or delete it
  }
}

/**
 * The only shape in which an integration leaves the API. The Jira token is masked for everyone;
 * the Slack webhook URL is itself a credential (anyone holding it can post to the channel), so
 * only roles that may edit integrations see it.
 */
export const toIntegrationView = (integration: Integration, canManage: boolean) => ({
  ...integration,
  jiraApiToken: integration.jiraApiToken ? REDACTED : integration.jiraApiToken,
  webhookUrl: visibleWebhook(integration.webhookUrl, canManage),
  hasJiraApiToken: !!integration.jiraApiToken,
  hasWebhookUrl: !!integration.webhookUrl,
});
