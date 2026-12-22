/** Two requirements at or above this Jaccard similarity are reported as possible duplicates. */
export const DUPLICATE_THRESHOLD = 0.6;
/** Texts with fewer distinct meaningful words are not compared: a few shared words would match by chance. */
const MIN_TOKENS = 4;

const STOP_WORDS = new Set(
  'a an and are as at be been by can could for from has have if in into is it its may must not of on or shall should so than that the their then there these they this those to was were when where which while will with would'.split(' '),
);

export interface ComparableRequirement {
  id: string;
  reqId: string;
  title: string;
  description: string;
}

export interface SimilarRequirement {
  id: string;
  reqId: string;
  title: string;
  /** Jaccard similarity, 0-1, two decimals. */
  similarity: number;
}

/** Distinct meaningful words, lower case, with a plural "s" removed. */
export function tokenize(text: string): Set<string> {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const meaningful = words.filter((word) => !STOP_WORDS.has(word));
  return new Set(meaningful.map((word) => (/[^s]s$/.test(word) && word.length > 3 ? word.slice(0, -1) : word)));
}

/** |A ∩ B| / |A ∪ B|. */
export function jaccard(sizeA: number, sizeB: number, shared: number): number {
  const union = sizeA + sizeB - shared;
  return union === 0 ? 0 : shared / union;
}

/**
 * Similar requirements per requirement ID. An inverted index (word -> requirements) means only pairs
 * that share a word are scored. With `onlyId`, only that requirement is compared with the others.
 */
export function findSimilar(items: readonly ComparableRequirement[], onlyId?: string): Map<string, SimilarRequirement[]> {
  const tokens = items.map((item) => tokenize(`${item.title} ${item.description}`));
  const index = buildIndex(tokens);
  const result = new Map<string, SimilarRequirement[]>();

  items.forEach((item, position) => {
    if (onlyId !== undefined && item.id !== onlyId) return;
    const matches = [...countShared(tokens[position], position, index)]
      .map(([other, shared]) => ({ other, similarity: jaccard(tokens[position].size, tokens[other].size, shared) }))
      .filter((match) => match.similarity >= DUPLICATE_THRESHOLD)
      .sort((a, b) => b.similarity - a.similarity || items[a.other].reqId.localeCompare(items[b.other].reqId))
      .map(({ other, similarity }) => toSimilar(items[other], similarity));
    if (matches.length > 0) result.set(item.id, matches);
  });
  return result;
}

function buildIndex(tokens: ReadonlyArray<Set<string>>): Map<string, number[]> {
  const index = new Map<string, number[]>();
  tokens.forEach((words, position) => {
    if (words.size < MIN_TOKENS) return;
    for (const word of words) {
      const positions = index.get(word);
      if (positions) positions.push(position);
      else index.set(word, [position]);
    }
  });
  return index;
}

function countShared(words: Set<string>, self: number, index: Map<string, number[]>): Map<number, number> {
  const shared = new Map<number, number>();
  if (words.size < MIN_TOKENS) return shared;
  for (const word of words) {
    for (const other of index.get(word) ?? []) {
      if (other !== self) shared.set(other, (shared.get(other) ?? 0) + 1);
    }
  }
  return shared;
}

const toSimilar = ({ id, reqId, title }: ComparableRequirement, similarity: number): SimilarRequirement => ({
  id,
  reqId,
  title,
  similarity: Math.round(similarity * 100) / 100,
});
