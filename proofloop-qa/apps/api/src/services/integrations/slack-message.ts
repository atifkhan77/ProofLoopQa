const MAX_FIELD = 300; // Slack rejects a section above 3000 characters

/** Slack treats &, < and > as markup: a title containing "<!channel>" must not notify everyone. */
export const escapeSlackText = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** One line of user text for a message: no line breaks, bounded, escaped (after cutting, so no entity is split). */
function field(value: string): string {
  const line = value.replace(/\s+/g, ' ').trim();
  return escapeSlackText(line.length > MAX_FIELD ? `${line.slice(0, MAX_FIELD)}…` : line);
}

const message = (text: string, lines: string[]) => ({
  text,
  blocks: [{ type: 'section', text: { type: 'mrkdwn', text: lines.join('\n') } }],
});

export interface FailedRunInfo {
  runId: string;
  projectName: string;
  trigger: string;
  passedCount: number;
  failedCount: number;
}

export function executionFailureMessage(run: FailedRunInfo) {
  const project = field(run.projectName);
  return message(`🚨 [ProofLoop] Automation Execution ${field(run.runId)} FAILED in project ${project}`, [
    '*🚨 Playwright Automation Execution Failed*',
    `*Project:* ${project}`,
    `*Run ID:* ${field(run.runId)}`,
    `*Trigger:* ${field(run.trigger)}`,
    `*Results:* :x: ${run.failedCount} Failed | :white_check_mark: ${run.passedCount} Passed`,
  ]);
}

export interface CriticalDefectInfo {
  bugId: string;
  title: string;
  reporterName: string;
  projectName: string;
}

export function criticalDefectMessage(defect: CriticalDefectInfo) {
  const [bugId, title] = [field(defect.bugId), field(defect.title)];
  return message(`🔥 [ProofLoop] CRITICAL Defect Logged: ${bugId} - ${title}`, [
    '*🔥 CRITICAL Defect Logged*',
    `*Project:* ${field(defect.projectName)}`,
    `*Bug ID:* ${bugId}`,
    `*Title:* ${title}`,
    `*Reporter:* ${field(defect.reporterName)}`,
    '*Severity:* `CRITICAL`',
  ]);
}
