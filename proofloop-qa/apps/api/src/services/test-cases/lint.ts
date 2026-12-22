/** Design review of test cases. Pure functions; every finding is a hint and never blocks saving. */

export type LintRule = 'NO_STEPS' | 'MISSING_EXPECTED_RESULT' | 'VAGUE_STEP' | 'NO_REQUIREMENT' | 'DUPLICATE_TITLE';

export interface LintHint {
  rule: LintRule;
  message: string;
}

export interface LintableTestCase {
  id: string;
  tcId: string;
  title: string;
  requirementId: string | null;
  steps: readonly { stepNumber: number; action: string; expectedResult: string }[];
}

const SIMILARITY_THRESHOLD = 0.8;
const MAX_LISTED = 3;

// Left in place of a real value: "-", "N/A", "TBD".
const PLACEHOLDER = /^(?:[-–—.?]*|n\/?a|none|tbd|todo)$/i;
const FILLER = /\b(?:etc|and so on|something|somehow|as needed|as appropriate|appropriately)\b/i;
const VAGUE_RESULT = /\b(?:as expected|properly|correctly)[.!]*$|^(?:it |this |that |everything |should |must )*(?:works?|working|ok|okay|fine|good|pass(?:es|ed)?|success(?:ful)?)[.!]*$/i;

// "Login" names no target. Latin only: other scripts write whole sentences without spaces.
const SINGLE_WORD = /^[\p{Script=Latin}\d]+[.!]*$/u;

const isMissing = (text: string) => PLACEHOLDER.test(text.trim());

function isVague(step: { action: string; expectedResult: string }): boolean {
  const action = step.action.trim();
  return SINGLE_WORD.test(action) || FILLER.test(action) || FILLER.test(step.expectedResult) || VAGUE_RESULT.test(step.expectedResult.trim());
}

const listSteps = (steps: readonly { stepNumber: number }[]) =>
  `${steps.length === 1 ? 'Step' : 'Steps'} ${steps.map((step) => step.stepNumber).join(', ')}`;

/** Hints that need only the test case itself. */
export function lintTestCase(testCase: LintableTestCase): LintHint[] {
  const hints: LintHint[] = [];
  const missing = testCase.steps.filter((step) => isMissing(step.expectedResult));
  const vague = testCase.steps.filter((step) => !missing.includes(step) && isVague(step));
  if (!testCase.steps.length) hints.push({ rule: 'NO_STEPS', message: 'Has no steps, so testers cannot repeat it the same way.' });
  if (missing.length) hints.push({ rule: 'MISSING_EXPECTED_RESULT', message: `${listSteps(missing)}: state the expected result.` });
  if (vague.length) hints.push({ rule: 'VAGUE_STEP', message: `${listSteps(vague)}: name the exact action and the visible outcome.` });
  if (!testCase.requirementId) hints.push({ rule: 'NO_REQUIREMENT', message: 'Not linked to a requirement, so it adds no coverage.' });
  return hints;
}

export const titleTokens = (title: string): Set<string> => new Set(title.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []);

/** Jaccard similarity: shared words / all words, 0..1. */
export function similarity(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const token of a) if (b.has(token)) shared++;
  return shared / (a.size + b.size - shared);
}

/** Each token set as an array with its rarest words first. */
function rarestFirst(tokenSets: readonly ReadonlySet<string>[]): string[][] {
  const frequency = new Map<string, number>();
  for (const tokens of tokenSets) for (const token of tokens) frequency.set(token, (frequency.get(token) ?? 0) + 1);
  return tokenSets.map((tokens) => [...tokens].sort((a, b) => frequency.get(a)! - frequency.get(b)! || (a < b ? -1 : 1)));
}

/**
 * Index pairs [i, j], i < j, of titles with a similarity of at least `threshold`.
 *
 * Prefix filtering avoids comparing every pair: with all sets in one global word order, two sets
 * that reach threshold t must share a word within their first |x| - ceil(t * |x|) + 1 words.
 * Rarest-first order keeps the candidate lists short.
 */
export function findSimilarTitles(titles: readonly string[], threshold = SIMILARITY_THRESHOLD): [number, number][] {
  const tokenSets = titles.map(titleTokens);
  const index = new Map<string, number[]>();
  const pairs: [number, number][] = [];
  rarestFirst(tokenSets).forEach((tokens, current) => {
    const candidates = new Set<number>();
    // The small tolerance keeps e.g. 0.8 * 5 from rounding up to 5.
    const prefix = tokens.slice(0, tokens.length - Math.ceil(threshold * tokens.length - 1e-9) + 1);
    for (const token of prefix) {
      const seen = index.get(token) ?? [];
      seen.forEach((other) => candidates.add(other));
      seen.push(current);
      index.set(token, seen);
    }
    for (const other of candidates) {
      if (similarity(tokenSets[other], tokenSets[current]) >= threshold) pairs.push([other, current]);
    }
  });
  return pairs;
}

function duplicateHint(ids: readonly string[]): LintHint {
  const more = ids.length - MAX_LISTED;
  const listed = ids.slice(0, MAX_LISTED).join(', ') + (more > 0 ? ` and ${more} more` : '');
  return { rule: 'DUPLICATE_TITLE', message: `Title is nearly the same as ${listed}.` };
}

/** Hints per test case ID; test cases without hints are left out. */
export function lintProject(testCases: readonly LintableTestCase[]): Map<string, LintHint[]> {
  const similar = new Map<number, string[]>();
  const note = (at: number, other: number) => {
    const ids = similar.get(at) ?? [];
    ids.push(testCases[other].tcId);
    similar.set(at, ids);
  };
  for (const [a, b] of findSimilarTitles(testCases.map((testCase) => testCase.title))) {
    note(a, b);
    note(b, a);
  }
  const result = new Map<string, LintHint[]>();
  testCases.forEach((testCase, position) => {
    const hints = lintTestCase(testCase);
    const duplicates = similar.get(position);
    if (duplicates) hints.push(duplicateHint(duplicates));
    if (hints.length) result.set(testCase.id, hints);
  });
  return result;
}
