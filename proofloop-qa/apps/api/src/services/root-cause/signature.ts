import { createHash } from 'node:crypto';
import { cutEnd, toLines } from './text';
import type { Category } from './types';

const MAX_LINES = 6;
const MAX_SIGNATURE_CHARS = 400;
const HASH_CHARS = 16;

const STACK_OR_CODE = /^\s{0,20}(?:at |>?\s{0,6}\d{1,6} \||\|)/;
const CALL_LOG_STEP = /^\s{0,20}-\s/;
const WAITING_FOR = /^\s{0,20}-\s{1,4}waiting for (?:locator|getBy|frameLocator)/;

/** Order matters: long, structured values first, single numbers last. */
const VARIABLE_PARTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(\s{0,10}Received(?: string| pattern| object| array)?:).*$/, '$1 <value>'],
  [/https?:\/\/[^\s"'`)<>/?#]+/gi, '<origin>'],
  [/\?[\w.~%+-]{1,100}=[^\s"'`)<>]*/g, '?<query>'],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<id>'],
  [/\b\d{4}-\d\d-\d\d(?:[T ]\d\d:\d\d(?::\d\d(?:\.\d{1,9})?)?(?:Z|[+-]\d\d:?\d\d)?)?/g, '<time>'],
  [/(?<![\w-])[\w.+-]{1,64}@[\w-]{1,63}\.[\w.-]{1,100}/g, '<email>'],
  [/(?<![\w>./\\-])(?:[A-Za-z]:|\.{1,2})?(?:[\\/][\w.@+-]{1,200}){2,40}(?::\d{1,9}){0,2}/g, '<path>'],
  [/\b(?=[0-9a-f]{0,40}\d)(?=[0-9a-f]{0,40}[a-f])[0-9a-f]{8,64}\b/gi, '<id>'],
  [/\b\d{1,12}(?:\.\d{1,9})?\s?(?:ms|s|sec|seconds|minutes)\b/g, '<duration>'],
  [/\d+/g, '<n>'],
];

const normaliseLine = (line: string): string =>
  VARIABLE_PARTS.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), line).replace(/\s+/g, ' ').trim();

/** Error text without the parts that change from run to run: numbers, ids, paths, timings, received values. */
export function normaliseMessage(message: string): string {
  const lines = toLines(message).filter((line) => {
    if (!line.trim() || STACK_OR_CODE.test(line) || line.trim() === 'Call log:') return false;
    return !CALL_LOG_STEP.test(line) || WAITING_FOR.test(line);
  });
  return cutEnd(lines.slice(0, MAX_LINES).map(normaliseLine).join('\n'), MAX_SIGNATURE_CHARS);
}

/** The category is part of it: the same assertion with "500" and with a wrong title are two problems. */
export const signatureOf = (category: Category, normalised: string): string =>
  createHash('sha256').update(`${category}\n${normalised}`).digest('hex').slice(0, HASH_CHARS);
