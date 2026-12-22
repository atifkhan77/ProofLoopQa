import {
  ACTION_VERBS, ACTOR_NOUNS, ADJECTIVAL_PARTICIPLES, AMBIGUOUS_TERMS, MIN_DESCRIPTION_WORDS, RULES, UNMEASURABLE_TERMS,
  type RuleId, type Severity,
} from './quality-rules';
import type { SimilarRequirement } from './similarity';

export type AnalysedField = 'title' | 'description' | 'acceptanceCriteria';

export interface Finding {
  ruleId: RuleId;
  ruleName: string;
  severity: Severity;
  field: AnalysedField;
  /** The offending text, or null when something is missing rather than wrong. */
  excerpt: string | null;
  message: string;
  suggestion: string;
}

export interface QualityReport {
  /** 0-100, see quality-rules.ts for the weights. */
  score: number;
  findings: Finding[];
  /** Points deducted per rule, so the score can be explained. */
  deductions: { ruleId: RuleId; ruleName: string; findings: number; points: number }[];
}

export interface AnalysableRequirement {
  title: string;
  description: string;
  acceptanceCriteria: readonly string[];
}

interface Segment {
  field: AnalysedField;
  text: string;
}

const EXCERPT_LENGTH = 120;
/** Obligations only: "so that the user can ..." explains a purpose, it is not a second behaviour. */
const OBLIGATION = /\b(?:shall|must|should|will)\b/gi;
const MEASURE = /\d+(?:[.,]\d+)?\s*(?:%|percent|ms|milliseconds?|s\b|secs?\b|seconds?|minutes?|hours?|days?|kb|mb|gb|users?|requests?|clicks?|items?|rows?|records?)/i;

/** Whole-word match; the lookarounds also work for terms that contain "/" or "-". */
const termPattern = (terms: readonly string[]) => {
  const longestFirst = [...terms].sort((a, b) => b.length - a.length);
  return new RegExp(`(?<![\\w-])(?:${longestFirst.join('|')})(?![\\w-])`, 'gi');
};

const AMBIGUOUS = termPattern(AMBIGUOUS_TERMS);
const UNMEASURABLE = termPattern(UNMEASURABLE_TERMS);
const ACTOR = new RegExp(`\\b(?:${ACTOR_NOUNS.join('|')})s?\\b`, 'i');
/** "The invoice printer shall ...": any noun phrase before a modal is an actor, a pronoun is not. */
const NAMED_SUBJECT = /\b(?:the|an?|each|every|all)\s+[\w-]+(?:\s+[\w-]+){0,3}\s+(?:shall|must|should|will|can|may)\b(?!\s+(?:not\s+)?be\b)/i;
const SECOND_ACTION = new RegExp(
  `\\b(?:shall|must|should|will|can|may)\\b.*?\\b(?:and|as well as)\\s+(?:also\\s+|then\\s+)?(?:${ACTION_VERBS.join('|')})\\b`,
  'i',
);
const PASSIVE = /\b(?:is|are|was|were|be|been|being)\s+(?:\w+ly\s+)?(\w{2,}ed|sent|shown|made|done|built|kept|written|given|hidden|chosen)\b(?!\s+by\b)/gi;

const splitSentences = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
const shorten = (text: string) => (text.length > EXCERPT_LENGTH ? `${text.slice(0, EXCERPT_LENGTH - 1)}…` : text);

function finding(ruleId: RuleId, field: AnalysedField, excerpt: string | null, message: string): Finding {
  const { name, severity, suggestion } = RULES[ruleId];
  return { ruleId, ruleName: name, severity, field, excerpt: excerpt === null ? null : shorten(excerpt), message, suggestion };
}

/** One finding per distinct term and field, so a repeated word is not punished twice. */
function findTerms(segments: readonly Segment[], ruleId: RuleId, pattern: RegExp, skip: (sentence: string) => boolean): Finding[] {
  const seen = new Set<string>();
  const findings: Finding[] = [];
  for (const { field, text } of segments) {
    for (const sentence of splitSentences(text)) {
      if (skip(sentence)) continue;
      for (const [term] of sentence.matchAll(pattern)) {
        const key = `${field}:${term.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push(finding(ruleId, field, sentence, `"${term}" can be read in different ways.`));
      }
    }
  }
  return findings;
}

function findUnmeasurable(segments: readonly Segment[]): Finding[] {
  return findTerms(segments, 'unmeasurable-term', UNMEASURABLE, (sentence) => MEASURE.test(sentence)).map((item) => ({
    ...item,
    message: item.message.replace('can be read in different ways', 'cannot be tested without a measurable target'),
  }));
}

function findCompound(description: string): Finding[] {
  return splitSentences(description)
    .filter((sentence) => (sentence.match(OBLIGATION)?.length ?? 0) > 1 || SECOND_ACTION.test(sentence))
    .map((sentence) => finding('compound-requirement', 'description', sentence, 'This sentence describes more than one behaviour.'));
}

function findPassive(description: string): Finding[] {
  const findings: Finding[] = [];
  for (const sentence of splitSentences(description)) {
    const phrase = [...sentence.matchAll(PASSIVE)].find((match) => !ADJECTIVAL_PARTICIPLES.includes(match[1].toLowerCase()));
    if (phrase) findings.push(finding('passive-voice', 'description', sentence, `"${phrase[0]}" does not say who acts.`));
  }
  return findings;
}

function findUndefinedActor({ title, description }: AnalysableRequirement): Finding[] {
  const text = `${title}. ${description}`;
  if (ACTOR.test(text) || NAMED_SUBJECT.test(text)) return [];
  return [finding('undefined-actor', 'description', null, 'No user role or system component is named.')];
}

function findTooShort(description: string): Finding[] {
  const words = description.split(/\s+/).filter(Boolean).length;
  if (words >= MIN_DESCRIPTION_WORDS) return [];
  return [finding('too-short', 'description', description, `The description has ${words} word(s); at least ${MIN_DESCRIPTION_WORDS} are expected.`)];
}

function findDuplicates(similar: readonly SimilarRequirement[]): Finding[] {
  return similar.map((other) =>
    finding('duplicate-requirement', 'description', `${other.reqId}: ${other.title}`, `${Math.round(other.similarity * 100)}% of the words match ${other.reqId}.`),
  );
}

function scoreFindings(findings: readonly Finding[]): Pick<QualityReport, 'score' | 'deductions'> {
  const deductions = Object.values(RULES)
    .map((rule) => {
      const count = findings.filter((item) => item.ruleId === rule.id).length;
      return { ruleId: rule.id, ruleName: rule.name, findings: count, points: Math.min(count * rule.weight, rule.maxDeduction) };
    })
    .filter((deduction) => deduction.findings > 0);
  const total = deductions.reduce((sum, deduction) => sum + deduction.points, 0);
  return { score: Math.max(0, 100 - total), deductions };
}

/** Rule-based, deterministic quality check of one requirement. `similar` comes from findSimilar(). */
export function analyseRequirement(requirement: AnalysableRequirement, similar: readonly SimilarRequirement[] = []): QualityReport {
  const { title, description, acceptanceCriteria } = requirement;
  const segments: Segment[] = [
    { field: 'title', text: title },
    { field: 'description', text: description },
    ...acceptanceCriteria.map((text): Segment => ({ field: 'acceptanceCriteria', text })),
  ];
  const missingCriteria =
    acceptanceCriteria.length === 0
      ? [finding('missing-acceptance-criteria', 'acceptanceCriteria', null, 'No acceptance criteria are defined.')]
      : [];
  const findings = [
    ...missingCriteria,
    ...findDuplicates(similar),
    ...findTooShort(description),
    ...findCompound(description),
    ...findTerms(segments, 'ambiguous-wording', AMBIGUOUS, () => false),
    ...findUnmeasurable(segments),
    ...findPassive(description),
    ...findUndefinedActor(requirement),
  ];
  return { ...scoreFindings(findings), findings };
}
