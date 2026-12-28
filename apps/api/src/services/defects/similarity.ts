const STOP_WORDS = new Set(
  'a an and are as at be been but by can does for from has have in into is it its not of on or so than that the then there this to was were when while will with'.split(' '),
);
const MAX_TEXT = 5_000;
const TITLE_WEIGHT = 0.7;
const MIN_SCORE = 0.35;

export interface DefectText {
  title: string;
  description?: string;
}

/** Distinct lower-case words without stop words; a plural "s" is dropped so "error" matches "errors". */
export function tokenize(text: string): Set<string> {
  const words = text.slice(0, MAX_TEXT).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const stems = words
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word))
    .map((word) => (word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word));
  return new Set(stems);
}

/** Dice coefficient, 0..1. Two empty sets share nothing. */
export function tokenSimilarity(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const token of a) if (b.has(token)) shared++;
  return (2 * shared) / (a.size + b.size);
}

/** The longest title words are the most selective ones for the candidate query. */
export const searchTokens = (title: string, limit = 8): string[] =>
  [...tokenize(title)].sort((a, b) => b.length - a.length || a.localeCompare(b)).slice(0, limit);

/** Best matches first. The description only counts when the draft already has one. */
export function rankSimilar<T extends DefectText>(draft: DefectText, candidates: readonly T[], limit = 5): Array<T & { score: number }> {
  const title = tokenize(draft.title);
  const description = tokenize(draft.description ?? '');
  const scoreOf = (candidate: T) => {
    const titleScore = tokenSimilarity(title, tokenize(candidate.title));
    if (description.size === 0) return titleScore;
    const descriptionScore = tokenSimilarity(description, tokenize(candidate.description ?? ''));
    return TITLE_WEIGHT * titleScore + (1 - TITLE_WEIGHT) * descriptionScore;
  };
  return candidates
    .map((candidate) => ({ ...candidate, score: Math.round(scoreOf(candidate) * 100) / 100 }))
    .filter((candidate) => candidate.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
