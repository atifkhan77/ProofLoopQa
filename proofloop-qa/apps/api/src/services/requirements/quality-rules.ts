/**
 * Rule catalogue of the requirement analyser. Everything here is fixed English word lists and
 * patterns: no model is involved, and the same text always gives the same findings.
 *
 * Score = 100 - sum over rules of min(findings * weight, maxDeduction), never below 0.
 */
export type RuleId =
  | 'missing-acceptance-criteria'
  | 'duplicate-requirement'
  | 'too-short'
  | 'compound-requirement'
  | 'ambiguous-wording'
  | 'unmeasurable-term'
  | 'passive-voice'
  | 'undefined-actor';

export type Severity = 'HIGH' | 'MEDIUM' | 'LOW';

export interface Rule {
  id: RuleId;
  name: string;
  severity: Severity;
  /** Points deducted per finding. */
  weight: number;
  /** Most points this rule can deduct from one requirement. */
  maxDeduction: number;
  suggestion: string;
}

export const RULES: Record<RuleId, Rule> = {
  'missing-acceptance-criteria': {
    id: 'missing-acceptance-criteria',
    name: 'Missing acceptance criteria',
    severity: 'HIGH',
    weight: 25,
    maxDeduction: 25,
    suggestion: 'Add at least one acceptance criterion that a tester can check as pass or fail.',
  },
  'duplicate-requirement': {
    id: 'duplicate-requirement',
    name: 'Possible duplicate',
    severity: 'HIGH',
    weight: 20,
    maxDeduction: 20,
    suggestion: 'Compare both requirements, then merge them or state how they differ.',
  },
  'too-short': {
    id: 'too-short',
    name: 'Too short',
    severity: 'MEDIUM',
    weight: 15,
    maxDeduction: 15,
    suggestion: 'Describe who does what, under which condition, and the expected result.',
  },
  'compound-requirement': {
    id: 'compound-requirement',
    name: 'Compound requirement',
    severity: 'MEDIUM',
    weight: 10,
    maxDeduction: 20,
    suggestion: 'Split it so that each requirement states one behaviour that can pass or fail on its own.',
  },
  'ambiguous-wording': {
    id: 'ambiguous-wording',
    name: 'Ambiguous wording',
    severity: 'MEDIUM',
    weight: 8,
    maxDeduction: 24,
    suggestion: 'Replace it with the exact cases, values or conditions that are meant.',
  },
  'unmeasurable-term': {
    id: 'unmeasurable-term',
    name: 'Unmeasurable term',
    severity: 'MEDIUM',
    weight: 8,
    maxDeduction: 24,
    suggestion: 'State a number and a unit, for example "within 2 seconds for 95% of requests".',
  },
  'passive-voice': {
    id: 'passive-voice',
    name: 'Passive voice',
    severity: 'LOW',
    weight: 5,
    maxDeduction: 10,
    suggestion: 'Name who or what performs the action.',
  },
  'undefined-actor': {
    id: 'undefined-actor',
    name: 'Undefined actor',
    severity: 'LOW',
    weight: 5,
    maxDeduction: 5,
    suggestion: 'Name the user role or system component that acts, for example "The customer can ...".',
  },
};

export const MIN_DESCRIPTION_WORDS = 8;

export const AMBIGUOUS_TERMS = [
  'and/or', 'etc', 'and so on', 'as appropriate', 'appropriate', 'adequate', 'as needed', 'as necessary', 'if possible',
  'where possible', 'if necessary', 'reasonable', 'acceptable', 'sufficient', 'several', 'various', 'some', 'many', 'few',
  'usually', 'normally', 'generally', 'typically', 'often', 'sometimes', 'as soon as possible', 'asap', 'tbd', 'todo', 'to be determined',
];

export const UNMEASURABLE_TERMS = [
  'fast', 'faster', 'quick', 'quickly', 'slow', 'rapid', 'rapidly', 'responsive', 'efficient', 'efficiently', 'high performance', 'performant',
  'user-friendly', 'user friendly', 'intuitive', 'easy', 'easily', 'simple', 'simply', 'seamless', 'seamlessly',
  'scalable', 'robust', 'reliable', 'reliably', 'flexible', 'optimal', 'minimal', 'modern', 'state of the art',
];

/** Verbs that, joined by "and" after a modal verb, start a second behaviour in the same sentence. */
export const ACTION_VERBS = [
  'add', 'allow', 'approve', 'archive', 'assign', 'calculate', 'cancel', 'create', 'delete', 'display', 'download', 'edit', 'email',
  'export', 'generate', 'import', 'invite', 'log', 'notify', 'print', 'receive', 'redirect', 'register', 'reject', 'remove', 'reset',
  'save', 'search', 'send', 'show', 'store', 'submit', 'sync', 'track', 'update', 'upload', 'validate', 'verify', 'view',
];

export const ACTOR_NOUNS = [
  'user', 'admin', 'administrator', 'customer', 'client', 'visitor', 'guest', 'member', 'operator', 'manager', 'employee', 'agent',
  'viewer', 'editor', 'owner', 'tester', 'engineer', 'lead', 'buyer', 'seller', 'system', 'application', 'app', 'service', 'server',
  'api', 'platform', 'website', 'site', 'page', 'form', 'module', 'worker', 'scheduler', 'database',
];

/** Participles used as adjectives ("is required"): not a hidden actor. */
export const ADJECTIVAL_PARTICIPLES = ['required', 'needed', 'supposed', 'allowed', 'related', 'based', 'interested', 'signed', 'logged', 'authenticated', 'authorized'];
