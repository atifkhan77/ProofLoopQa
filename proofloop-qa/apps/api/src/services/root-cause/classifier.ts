import { RULES, type Rule } from './rules';
import { cutEnd, toLines } from './text';
import type { Category, Confidence, EvidenceSource } from './types';

const MAX_EXCERPT_CHARS = 300;
const EXCERPT_LINES = 6;

/**
 * How far a match can be trusted. A test's own error and the runner's messages describe the failure
 * itself. Other console lines may belong to a passing test, and a defect is a person's description.
 */
const CONFIDENCE: Record<Rule['strength'], Record<EvidenceSource, Confidence>> = {
  specific: { TEST_ERROR: 'HIGH', RUNNER: 'HIGH', LOG: 'MEDIUM', DEFECT: 'MEDIUM' },
  generic: { TEST_ERROR: 'MEDIUM', RUNNER: 'MEDIUM', LOG: 'LOW', DEFECT: 'LOW' },
};

export interface Classification {
  category: Category;
  confidence: Confidence;
  excerpt: string;
}

/** The matching line with the lines after it; for a test error also its first line. All quoted, nothing rephrased. */
function excerptAt(lines: readonly string[], index: number, source: EvidenceSource): string {
  if (source === 'RUNNER') return cutEnd(lines[index].trim(), MAX_EXCERPT_CHARS);
  const quoted = lines.slice(index, index + EXCERPT_LINES).filter((line) => line.trim());
  const first = lines.findIndex((line) => line.trim());
  const opening = source === 'TEST_ERROR' && first >= 0 && first < index ? [lines[first], '[...]'] : [];
  return cutEnd([...opening, ...quoted].join('\n').trim(), MAX_EXCERPT_CHARS);
}

function matchRule(rule: Rule, lines: readonly string[], source: EvidenceSource): number {
  if (rule.sources && !rule.sources.includes(source)) return -1;
  const index = lines.findIndex((line) => rule.pattern.test(line));
  if (index === -1) return -1;
  if (rule.requires && !lines.some((line) => rule.requires!.test(line))) return -1;
  if (rule.unless && lines.some((line) => rule.unless!.test(line))) return -1;
  return index;
}

/** Classifies cleaned, length-limited text. Without a match the category is UNKNOWN and the start is quoted. */
export function classifyText(text: string, source: EvidenceSource): Classification {
  const lines = toLines(text);
  for (const rule of RULES) {
    const index = matchRule(rule, lines, source);
    if (index >= 0) {
      return { category: rule.category, confidence: CONFIDENCE[rule.strength][source], excerpt: excerptAt(lines, index, source) };
    }
  }
  const start = Math.max(0, lines.findIndex((line) => line.trim()));
  return { category: 'UNKNOWN', confidence: 'LOW', excerpt: excerptAt(lines, start, source) };
}
