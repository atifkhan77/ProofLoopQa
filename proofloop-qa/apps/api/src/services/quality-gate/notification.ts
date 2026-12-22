import { prisma } from '../../db';
import { sendSlackWebhook } from '../integration.service';
import { escapeSlackText } from '../integrations/slack-message';
import type { GateResult } from './evaluate';

const MAX_SECTION = 3000; // Slack rejects the whole message above this
const MAX_NAME = 100;

const cut = (text: string, limit: number) => (text.length > limit ? `${text.slice(0, limit - 1)}…` : text);
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Escaped lines joined up to Slack's limit; whole lines are dropped, so no entity is cut in half. */
function joinLines(lines: string[]): string {
  let text = '';
  for (const line of lines) {
    const next = text ? `${text}\n${line}` : line;
    if (next.length > MAX_SECTION - 2) return `${text}\n…`;
    text = next;
  }
  return text;
}

type GateVerdict = Pick<GateResult, 'status' | 'blockingReasons' | 'warnings'>;

export function gateMessage(projectName: string, releaseName: string | null, verdict: GateVerdict) {
  const project = escapeSlackText(cut(oneLine(projectName), MAX_NAME));
  const release = releaseName && escapeSlackText(cut(oneLine(releaseName), MAX_NAME));
  const isGo = verdict.status === 'GO';
  const lines = [
    `*Project:* ${project}`,
    ...(release ? [`*Release:* ${release}`] : []),
    isGo ? '✅ No release criterion is violated. Status: *GO*' : '🚫 Release *BLOCKED*. Reasons:',
    ...verdict.blockingReasons.map((reason) => `• ${escapeSlackText(oneLine(reason))}`),
    ...verdict.warnings.map((warning) => `⚠️ ${escapeSlackText(oneLine(warning))}`),
  ];
  return {
    text: `[ProofLoop] Quality Gate Evaluated for ${project}: ${verdict.status}`,
    blocks: [
      { type: 'header', text: { type: 'plain_text', text: `Quality Gate: ${verdict.status}` } },
      { type: 'section', text: { type: 'mrkdwn', text: joinLines(lines) } },
    ],
  };
}

export interface NotificationResult {
  sent: boolean;
  error: string | null;
}

/** Never throws for a delivery problem: the verdict stands whether or not Slack heard about it. */
export async function notifySlack(
  project: { id: string; name: string },
  releaseName: string | null,
  verdict: GateVerdict,
): Promise<NotificationResult> {
  const slack = await prisma.integration.findUnique({ where: { projectId_type: { projectId: project.id, type: 'SLACK' } } });
  if (!slack?.enabled || !slack.webhookUrl) return { sent: false, error: 'Slack is not configured or is disabled for this project' };
  const result = await sendSlackWebhook(slack.webhookUrl, gateMessage(project.name, releaseName, verdict));
  return { sent: result.success, error: result.success ? null : (result.error ?? 'The message could not be sent to Slack') };
}
