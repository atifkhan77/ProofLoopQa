import type { RequirementText } from './types';

export interface NumericLimit {
  /** Text the limit was read from, e.g. "at most 10 items". */
  phrase: string;
  unit: string;
  min?: number;
  max?: number;
  minInclusive: boolean;
  maxInclusive: boolean;
  /** Smallest meaningful change: 1 for integers, 0.01 for "10.50". */
  step: number;
  decimals: number;
}

// The lookbehind keeps matching linear on long digit runs and avoids starting inside a number.
const NUMBER = String.raw`(?<![\d.,])[$€£]?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)`;
const STOP = 'and|or|to|per|in|of|on|at|by|for|from|with|when|if|is|are|be|the|an?|after|before|must|will|should|shall|can|may|then|than';
const UNIT = String.raw`(?:\s*(%)|[\s-]+((?!(?:${STOP}|or)\b)[a-z]{1,30}\b(?:\s+(?!(?:${STOP}|long)\b)[a-z]{1,30}\b)?))?`;

const LIMIT_WORDS = {
  max: String.raw`at most|no more than|not more than|no longer than|not longer than|no later than|not(?: be)? (?:more|greater|longer) than|up to|(?:a )?maximum(?: length)?(?: of| is|:)?|max\.?|not exceed(?:ing)?|cannot exceed|within`,
  min: String.raw`at least|no less than|no fewer than|not(?: be)? (?:less|fewer|shorter) than|(?:a )?minimum(?: length)?(?: of| is|:)?|min\.?`,
  below: String.raw`less than|fewer than|shorter than|under|below`,
  above: String.raw`more than|greater than|longer than|over|above|exceed(?:s|ing)?`,
} as const;
type LimitKind = keyof typeof LIMIT_WORDS;

const RANGE = new RegExp(String.raw`\b(?:between|from)?\s*${NUMBER}\s*(?:and|to|-|–)\s*${NUMBER}${UNIT}`, 'gi');
const PREFIXED = new RegExp(
  String.raw`\b(?:(${LIMIT_WORDS.max})|(${LIMIT_WORDS.min})|(${LIMIT_WORDS.below})|(${LIMIT_WORDS.above}))\s+${NUMBER}${UNIT}`,
  'gi',
);
const SUFFIXED = new RegExp(String.raw`${NUMBER}${UNIT}\s+(?:or (more|longer|greater|above|less|fewer|below|shorter)|(maximum|minimum))\b`, 'gi');

const toNumber = (text: string) => Number(text.replace(/,/g, ''));
const decimalsOf = (text: string) => text.split('.')[1]?.length ?? 0;

function limitOf(phrase: string, unit: string | undefined, decimals: number, bounds: Partial<NumericLimit>): NumericLimit {
  return { phrase: phrase.trim(), unit: unit?.trim() ?? '', minInclusive: true, maxInclusive: true, decimals, step: 1 / 10 ** decimals, ...bounds };
}

const singleBound = (kind: LimitKind, value: number): Partial<NumericLimit> =>
  ({
    max: { max: value },
    min: { min: value },
    below: { max: value, maxInclusive: false },
    above: { min: value, minInclusive: false },
  })[kind];

function readRange(match: RegExpExecArray): NumericLimit | null {
  const [phrase, low, high, percent, word] = match;
  const [min, max] = [toNumber(low), toNumber(high)];
  const hasKeyword = /^\s*(?:between|from)/i.test(phrase);
  const unit = percent ?? word;
  // "12-31" or "3 and 4" without a unit or keyword is more likely a date, a reference or a list.
  if (min >= max || (!hasKeyword && (!unit || /\band\b/i.test(phrase)))) return null;
  return limitOf(phrase, unit, Math.max(decimalsOf(low), decimalsOf(high)), { min, max });
}

function readPrefixed(match: RegExpExecArray): NumericLimit {
  const [phrase, max, min, below, , value, percent, word] = match;
  const kind: LimitKind = max ? 'max' : min ? 'min' : below ? 'below' : 'above';
  return limitOf(phrase, percent ?? word, decimalsOf(value), singleBound(kind, toNumber(value)));
}

function readSuffixed(match: RegExpExecArray): NumericLimit {
  const [phrase, value, percent, word, comparison, extreme] = match;
  const isMinimum = /^(?:more|longer|greater|above|minimum)$/i.test(comparison ?? extreme);
  return limitOf(phrase, percent ?? word, decimalsOf(value), singleBound(isMinimum ? 'min' : 'max', toNumber(value)));
}

/** Numeric limits stated in the text, e.g. "between 8 and 64 characters" or "within 120 seconds". */
export function findNumericLimits(text: string): NumericLimit[] {
  const limits: NumericLimit[] = [];
  let rest = text;
  for (const [pattern, read] of [[RANGE, readRange], [SUFFIXED, readSuffixed], [PREFIXED, readPrefixed]] as const) {
    for (const match of [...rest.matchAll(pattern)]) {
      const limit = read(match);
      if (!limit) continue;
      limits.push(limit);
      // Blank it out so that a later pattern does not read the same number again.
      rest = rest.slice(0, match.index) + ' '.repeat(match[0].length) + rest.slice(match.index + match[0].length);
    }
  }
  return limits;
}

export interface BoundaryValue {
  value: string;
  isInside: boolean;
}

/** Three-value boundary analysis (just below, on, just above) for each bound of a limit. */
export function boundaryValues(limit: NumericLimit): BoundaryValue[] {
  const isInside = (value: number) =>
    (limit.min === undefined || value > limit.min || (limit.minInclusive && value === limit.min)) &&
    (limit.max === undefined || value < limit.max || (limit.maxInclusive && value === limit.max));
  const round = (value: number) => Number(value.toFixed(limit.decimals));
  const candidates = [limit.min, limit.max]
    .filter((bound) => bound !== undefined)
    .flatMap((bound) => [round(bound - limit.step), bound, round(bound + limit.step)]);
  // A negative length, count or duration cannot be entered.
  const values = [...new Set(candidates)].filter((value) => value >= 0).sort((a, b) => a - b);
  const suffix = limit.unit === '%' ? '%' : limit.unit && ` ${limit.unit}`;
  return values.map((value) => ({ value: `${value.toFixed(limit.decimals)}${suffix}`, isInside: isInside(value) }));
}

const STATE_WORDS =
  /\b(status|state|transitions?|draft|approv(?:e|ed|al)|reject(?:ed)?|publish(?:ed)?|archiv(?:e|ed)|activ(?:e|ate|ated)|deactivat(?:e|ed)|expir(?:e|es|ed|y)|lock(?:s|ed)?|unlock(?:ed)?|cancel(?:s|led|ed)?|suspend(?:ed)?|reopen(?:ed)?|closed?|pending|session|time[sd]?\s?out)\b/i;
const SECURITY_WORDS =
  /\b(log[\s-]?in|sign[\s-]?in|passwords?|passcode|otp|mfa|2fa|tokens?|sessions?|authenticat\w*|authoriz\w*|permissions?|roles?|admin\w*|access|payments?|cards?|bank|personal data|pii|encrypt\w*|upload\w*|secrets?|credentials?)\b/i;

export const mentionsState = (text: string): boolean => STATE_WORDS.test(text);
export const mentionsSecurity = (text: string): boolean => SECURITY_WORDS.test(text);

/** Testable statements: every acceptance criterion, else the sentences of the description, else the title. */
export function statementsOf(requirement: Pick<RequirementText, 'title' | 'description' | 'acceptanceCriteria'>): string[] {
  const clean = (text: string) => text.replace(/\s+/g, ' ').replace(/^[-*•\s]+/, '').trim();
  const criteria = requirement.acceptanceCriteria.map(clean).filter(Boolean);
  const sentences = requirement.description.split(/(?<=[.!?])\s+|\n+/).map(clean).filter((sentence) => sentence.length > 3);
  const statements = criteria.length > 0 ? criteria : sentences;
  return [...new Set(statements.length > 0 ? statements : [clean(requirement.title)])];
}

/** Everything the requirement says, for keyword and limit detection. */
export const fullText = (requirement: Pick<RequirementText, 'title' | 'description' | 'acceptanceCriteria'>): string =>
  [requirement.title, requirement.description, ...requirement.acceptanceCriteria].join('\n');
