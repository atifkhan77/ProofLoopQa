import { techniquesFromTags, type Technique } from './types';

export interface ExistingCase {
  id: string;
  tcId: string;
  title: string;
  tags: string[];
}

export interface DuplicateMatch {
  testCaseId: string;
  tcId: string;
  title: string;
  /** 0 to 1, rounded to two decimals. */
  similarity: number;
}

const DUPLICATE_THRESHOLD = 0.7;
const STOP_WORDS = new Set(['a', 'an', 'the', 'is', 'are', 'be', 'of', 'to', 'in', 'on', 'for', 'and', 'or', 'with', 'that', 'this', 'it', 'as', 'by', 'test', 'verify', 'check', 'case']);

/** Lower-case words without accents, filler words and a plural "s". */
export function tokenize(text: string): Set<string> {
  const words = text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(words.filter((word) => !STOP_WORDS.has(word)).map((word) => (/[^s]s$/.test(word) && word.length > 3 ? word.slice(0, -1) : word)));
}

/** Dice coefficient of two token sets: 1 = same words, 0 = nothing in common. */
export function tokenSimilarity(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  const shared = [...a].filter((token) => b.has(token)).length;
  return (2 * shared) / (a.size + b.size);
}

/**
 * Builds a lookup for the most similar existing test case. Cases that are known to use another
 * technique are no duplicates: a boundary and a negative test of one rule share most of their words.
 */
export function createDuplicateFinder(existing: readonly ExistingCase[]) {
  const indexed = existing.map((testCase) => ({ testCase, tokens: tokenize(testCase.title), techniques: techniquesFromTags(testCase.tags) }));
  return (draft: { title: string; technique: Technique }): DuplicateMatch | null => {
    const tokens = tokenize(draft.title);
    let best: DuplicateMatch | null = null;
    for (const { testCase, tokens: other, techniques } of indexed) {
      if (techniques.length > 0 && !techniques.includes(draft.technique)) continue;
      const similarity = Math.round(tokenSimilarity(tokens, other) * 100) / 100;
      if (similarity >= DUPLICATE_THRESHOLD && similarity > (best?.similarity ?? 0)) {
        best = { testCaseId: testCase.id, tcId: testCase.tcId, title: testCase.title, similarity };
      }
    }
    return best;
  };
}
