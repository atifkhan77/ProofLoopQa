import { prisma } from '../db';
import { describeError } from '../utils/redact';
import { openWebhook } from './integrations/credentials';
import { commonStatusError, deliver, type Transport } from './integrations/http-delivery';
import { IntegrationError } from './integrations/integration-error';
import { checkProject, type JiraAccess } from './integrations/jira-client';
import { pushDefect } from './integrations/jira-sync.service';
import { findIntegration } from './integrations/settings.service';
import { criticalDefectMessage, executionFailureMessage, type CriticalDefectInfo, type FailedRunInfo } from './integrations/slack-message';

/**
 * Entry points for other modules. None of them throws: a broken integration must not fail the
 * action that triggered it. Implementation: services/integrations/.
 */

type DeliveryResult = { success: boolean; error?: string };

/** Only messages written for users leave this module; anything else could carry a URL or token. */
function toResult(error: unknown, fallback: string): DeliveryResult {
  if (error instanceof IntegrationError) return { success: false, error: error.message };
  console.error('[integration.service] unexpected error:', describeError(error));
  return { success: false, error: fallback };
}

function slackStatusError(status: number): string {
  const common = commonStatusError(status, 'Slack');
  if (common) return common.message;
  if (status === 403 || status === 404 || status === 410) return `Slack does not accept this webhook any more (status ${status}). Create a new one.`;
  return `Slack rejected the message (status ${status})`;
}

/** `webhookUrl` may be the stored (encrypted) value or a plain URL. */
export async function sendSlackWebhook(webhookUrl: string, payload: Record<string, unknown>, transport?: Transport): Promise<DeliveryResult> {
  try {
    const { status } = await deliver(
      { method: 'POST', url: openWebhook(webhookUrl), headers: { 'Content-Type': 'application/json' }, body: payload },
      { target: 'Webhook target', repeatable: true, transport }, // a message sent twice is better than one lost
    );
    return status >= 200 && status < 300 ? { success: true } : { success: false, error: slackStatusError(status) };
  } catch (error) {
    return toResult(error, 'The message could not be sent to Slack');
  }
}

async function alertProject(projectId: string, what: string, payload: Record<string, unknown>): Promise<void> {
  try {
    const integration = await findIntegration(projectId, 'SLACK');
    if (!integration?.enabled || !integration.webhookUrl) return;
    const result = await sendSlackWebhook(integration.webhookUrl, payload);
    if (!result.success) console.error(`[integration.service] Slack ${what} alert not delivered: ${result.error}`);
  } catch (error) {
    console.error(`[integration.service] Slack ${what} alert failed:`, describeError(error));
  }
}

export const sendSlackExecutionFailureAlert = (projectId: string, runInfo: FailedRunInfo): Promise<void> =>
  alertProject(projectId, 'execution failure', executionFailureMessage(runInfo));

export const sendSlackCriticalDefectAlert = (projectId: string, defectInfo: CriticalDefectInfo): Promise<void> =>
  alertProject(projectId, 'critical defect', criticalDefectMessage(defectInfo));

/** Automatic push of a new defect, recorded in the audit trail under its reporter. */
export async function createJiraIssueForDefect(
  projectId: string,
  defect: { id: string; bugId: string; title: string; description: string; stepsToReproduce?: string | null; severity: string },
  transport?: Transport,
): Promise<string | null> {
  try {
    const integration = await findIntegration(projectId, 'JIRA');
    if (!integration?.enabled) return null;
    const { reporter, project } = await prisma.defect.findUniqueOrThrow({
      where: { id: defect.id },
      select: { reporter: { select: { id: true, role: true } }, project: { select: { organizationId: true } } },
    });
    const actor = { ...reporter, organizationId: project.organizationId };
    return (await pushDefect(actor, projectId, defect, transport)).issueKey;
  } catch (error) {
    console.error('[integration.service] Failed to push defect to Jira:', describeError(error));
    return null;
  }
}

export async function testJiraConnection(data: JiraAccess & { jiraProjectKey: string }, transport?: Transport): Promise<DeliveryResult> {
  try {
    await checkProject(data, data.jiraProjectKey, transport);
    return { success: true };
  } catch (error) {
    return toResult(error, 'The connection to Jira failed');
  }
}
