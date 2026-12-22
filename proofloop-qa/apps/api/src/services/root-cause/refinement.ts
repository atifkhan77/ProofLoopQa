import { z } from 'zod';
import { UNTRUSTED_NOTICE, wrapUntrusted } from '../ai/untrusted';
import { completeJson } from '../llm-client';
import type { AnalysisDraft } from './analysis';
import { maskForModel } from './secrets';
import { cutEnd, cutStart } from './text';
import { CATEGORIES, type RootCauseAnalysis } from './types';

const MAX_SENT_FAILURES = 8;
const MAX_SENT_MESSAGE_CHARS = 1_000;
const MAX_SENT_LOG_CHARS = 4_000;
const TIMEOUT_MS = 45_000;

const answerSchema = z.object({
  category: z.enum(CATEGORIES),
  hypothesis: z.string().trim().min(1).max(1_500),
  likelyCulprit: z.string().trim().min(1).max(300),
  suggestedRemediation: z.string().trim().min(1).max(2_000),
});

const SYSTEM_PROMPT = `You are a senior QA engineer who finds the root cause of test failures.
${UNTRUSTED_NOTICE}

Rules
- Use only facts from the data. Never invent file names, values, components or events.
- If the data does not show a cause, use the category UNKNOWN and say what information is missing.
- "ruleBasedCategory" is the result of simple pattern matching. Correct it if the data contradicts it.
- "hypothesis": at most 4 sentences. "suggestedRemediation": concrete next steps.
- Return ONLY a JSON object: {"category": one of ${CATEGORIES.join(' | ')}, "hypothesis": string, "likelyCulprit": string, "suggestedRemediation": string}`;

/** What the model gets to see: masked and shortened. Exported so that tests can check it. */
export function buildModelInput({ analysis, failures }: AnalysisDraft, subject: string, log: string) {
  return {
    subject: cutEnd(maskForModel(subject), 300),
    ruleBasedCategory: analysis.category,
    failureCount: analysis.failureCount,
    failures: failures.slice(0, MAX_SENT_FAILURES).map(({ title, file, message }) => ({
      title: title && maskForModel(title),
      file,
      error: cutEnd(maskForModel(message), MAX_SENT_MESSAGE_CHARS),
    })),
    logTail: cutStart(maskForModel(log), MAX_SENT_LOG_CHARS),
  };
}

export interface Refined {
  analysis: RootCauseAnalysis;
  /** Why the rule-based result is shown although AI was asked for. */
  warning: string | null;
}

/**
 * Lets the model reword and correct a rule-based analysis. Evidence always stays the quoted text
 * found by the rules, and the confidence is ours: a model's own certainty says little.
 */
export async function refineWithAi(draft: AnalysisDraft, subject: string, log: string, complete: typeof completeJson = completeJson): Promise<Refined> {
  const { analysis, failures } = draft;
  if (!log.trim() && failures.every((failure) => !failure.message.trim())) {
    return { analysis, warning: 'AI was not used: there is no error text or log to analyse.' };
  }
  const answer = await complete({
    system: SYSTEM_PROMPT,
    prompt: `Find the root cause.\n${wrapUntrusted(buildModelInput(draft, subject, log))}`,
    schema: answerSchema,
    timeoutMs: TIMEOUT_MS,
  });
  if (!answer) return { analysis, warning: 'AI is not configured or gave no usable answer, so the rule-based result is shown.' };

  const agrees = answer.data.category === analysis.category && analysis.category !== 'UNKNOWN';
  return {
    analysis: {
      ...analysis,
      ...answer.data,
      confidence: agrees ? analysis.confidence : 'LOW',
      confidenceReason: agrees
        ? `The AI and the fixed rules came to the same category. ${analysis.confidenceReason}`
        : `The AI chose a category that the fixed rules do not confirm (rules: ${analysis.category}). Check it against the evidence.`,
      source: 'AI',
      model: answer.model,
    },
    warning: null,
  };
}
