import { prisma } from '@proofloop/prisma';
import { decryptSecret, VAULT_CONTEXT } from '@proofloop/shared';

const TIMEOUT_MS = 10_000;

/** Slack incoming webhooks live on https://hooks.slack.com only. */
export function isSlackWebhookUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === 'https:' && url.hostname === 'hooks.slack.com' && url.port === '';
}

/** Slack treats &, < and > as markup: a project named "<!channel>" must not notify everyone. */
const escapeSlack = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export interface FailedRun {
  runId: string;
  trigger: string;
  passedCount: number;
  failedCount: number;
  projectName: string;
}

export function failureMessage(run: FailedRun) {
  const project = escapeSlack(run.projectName);
  const text = [
    '*🚨 Playwright Automation Execution Failed*',
    `*Project:* ${project}`,
    `*Run ID:* ${run.runId}`,
    `*Trigger:* ${run.trigger}`,
    `*Results:* :x: ${run.failedCount} Failed | :white_check_mark: ${run.passedCount} Passed`,
  ].join('\n');
  return {
    text: `🚨 [ProofLoop] Automation Execution ${run.runId} FAILED in project ${project}`,
    blocks: [{ type: 'section', text: { type: 'mrkdwn', text } }],
  };
}

/** Posts a failed run to the project's Slack channel, if one is configured. Never throws. */
export async function notifyRunFailed(executionId: string): Promise<void> {
  try {
    const run = await prisma.automationExecution.findUnique({
      where: { id: executionId },
      include: { automationProject: { include: { project: { select: { id: true, name: true } } } } },
    });
    if (!run) return;
    const { project } = run.automationProject;
    const integration = await prisma.integration.findFirst({ where: { projectId: project.id, type: 'SLACK', enabled: true } });
    if (!integration?.webhookUrl) return;

    // SSRF: the worker has no DNS-checking agent, so it only posts to Slack's own webhook host
    // over https and never follows redirects.
    const webhook = decryptSecret(integration.webhookUrl, VAULT_CONTEXT.slackWebhook);
    if (!isSlackWebhookUrl(webhook)) return;
    const response = await fetch(webhook, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(failureMessage({ ...run, projectName: project.name })),
    });
    if (!response.ok) console.error(`[notifier] Slack answered ${response.status} for run ${executionId}`);
  } catch (error) {
    // Message only: the error object could carry the webhook URL, which is a credential.
    console.error(`[notifier] Slack alert for run ${executionId} failed: ${(error as Error).message}`);
  }
}
