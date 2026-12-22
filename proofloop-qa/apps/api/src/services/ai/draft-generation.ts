import { z } from 'zod';
import { draftSchema } from '../../validations/ai.validation';
import { completeJson, isLlmConfigured } from '../llm-client';
import { createDuplicateFinder, type DuplicateMatch, type ExistingCase } from './similarity';
import { generateFromTemplate } from './template-generator';
import { PRIORITIES, TECHNIQUES, TEST_TYPES, type DraftContent, type DraftSource, type RequirementText } from './types';
import { UNTRUSTED_NOTICE, wrapUntrusted } from './untrusted';

export interface GeneratedDraft extends Omit<DraftContent, 'steps'> {
  steps: { stepNumber: number; action: string; expectedResult: string }[];
  possibleDuplicate: DuplicateMatch | null;
}

export interface GenerationResult {
  drafts: GeneratedDraft[];
  source: DraftSource;
  model: string | null;
  /** Set when a provider is configured but the template had to be used. */
  warning: string | null;
}

/** Reasoning models need well over the client's default. */
const GENERATION_TIMEOUT_MS = 90_000;
const MAX_PROMPT_CHARS = 60_000;
const MAX_EXISTING_TITLES = 100;

const modelAnswerSchema = z.object({ testCases: z.array(draftSchema).min(1).max(15) });

const SYSTEM_PROMPT = `You are a senior QA engineer who designs test cases from one requirement.
${UNTRUSTED_NOTICE}

Rules
- Base every test case on the requirement and its acceptance criteria. Do not invent rules, limits, field names, or messages. Where the text leaves the outcome open, say in expectedResult that it must be clarified.
- Cover each acceptance criterion. Use these techniques where they fit: EQUIVALENCE_PARTITIONING (typical valid input), BOUNDARY (values below, on, and above a stated limit), NEGATIVE (invalid input or unmet condition), STATE (status changes, expiry, repetition), SECURITY (missing permission, abuse).
- Do not repeat a test case that is listed in existingTestCaseTitles.
- Write 3 to 10 test cases, each with 1 to 10 steps.

Answer with one JSON object and nothing else:
{"testCases":[{"title":string (max 200 characters),"description":string,"preconditions":string,"technique":${TECHNIQUES.map((t) => `"${t}"`).join('|')},"priority":${PRIORITIES.map((p) => `"${p}"`).join('|')},"testType":${TEST_TYPES.map((t) => `"${t}"`).join('|')},"steps":[{"action":string,"expectedResult":string}]}]}`;

function buildPrompt(requirement: RequirementText, existingTitles: string[]): string {
  const data = { requirement, existingTestCaseTitles: existingTitles.slice(0, MAX_EXISTING_TITLES) };
  return `Design test cases for this requirement.\n${wrapUntrusted(data)}`;
}

async function generateContent(requirement: RequirementText, existingTitles: string[]) {
  const template = (warning: string | null) => ({ content: generateFromTemplate(requirement), source: 'TEMPLATE' as const, model: null, warning });
  if (!isLlmConfigured()) return template(null);

  const prompt = buildPrompt(requirement, existingTitles);
  if (prompt.length > MAX_PROMPT_CHARS) return template('The requirement is too long for the AI provider. These drafts come from the template.');

  const answer = await completeJson({ system: SYSTEM_PROMPT, prompt, schema: modelAnswerSchema, timeoutMs: GENERATION_TIMEOUT_MS });
  if (!answer) return template('The AI provider gave no usable answer. These drafts come from the template.');
  return { content: answer.data.testCases, source: 'AI' as const, model: answer.model, warning: null };
}

/**
 * Drafts for review. Nothing is stored here.
 * `existing` = the project's test cases; `linkedTitles` = titles already linked to this requirement.
 */
export async function generateDrafts(requirement: RequirementText, existing: ExistingCase[], linkedTitles: string[]): Promise<GenerationResult> {
  const { content, ...origin } = await generateContent(requirement, linkedTitles);
  const findDuplicate = createDuplicateFinder(existing);
  const drafts = content.map((draft) => ({
    ...draft,
    steps: draft.steps.map((step, index) => ({ stepNumber: index + 1, ...step })),
    possibleDuplicate: findDuplicate(draft),
  }));
  return { drafts, ...origin };
}
