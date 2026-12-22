import { REDACTED } from '../../utils/redact';

/**
 * Masks vault secrets that a server echoes back, before anything is evaluated or stored.
 * The same pass makes the value storable: PostgreSQL JSON rejects NUL and unpaired surrogates,
 * and extremely deep nesting would overflow the stack of every later traversal.
 */
const MAX_DEPTH = 100;
const TOO_DEEP = '[nested too deeply to store]';
/** Shorter secrets are masked only when they are the whole value: replacing "1" everywhere destroys the response. */
const MIN_SUBSTRING_LENGTH = 4;
// eslint-disable-next-line no-control-regex
const UNSTORABLE = /\u0000|\p{Surrogate}/gu;

/** Forms in which a server typically returns a value it received. */
function encodings(secret: string): string[] {
  const wellFormed = secret.replace(UNSTORABLE, '\uFFFD');
  const url = encodeURIComponent(wellFormed);
  return [
    secret,
    wellFormed,
    url,
    url.toLowerCase(),
    url.replace(/%20/g, '+'),
    JSON.stringify(secret).slice(1, -1),
    Buffer.from(secret).toString('base64'),
    Buffer.from(secret).toString('base64url'),
  ];
}

export interface Masker {
  text(value: string): string;
  json(value: unknown): unknown;
}

export function createMasker(secrets: readonly string[]): Masker {
  const present = secrets.filter((s) => s !== '');
  const whole = new Set(present);
  const parts = [...new Set(present.filter((s) => s.length >= MIN_SUBSTRING_LENGTH).flatMap(encodings))]
    // Longest first, so a secret that contains another one is not left half visible.
    .sort((a, b) => b.length - a.length);

  const text = (value: string): string => {
    if (whole.has(value)) return REDACTED;
    const masked = parts.reduce((result, part) => result.replaceAll(part, REDACTED), value);
    return masked.replace(UNSTORABLE, '\uFFFD');
  };

  const json = (value: unknown, depth = 0): unknown => {
    if (typeof value === 'string') return text(value);
    if (typeof value === 'number') return whole.has(String(value)) ? REDACTED : value;
    if (value === null || typeof value !== 'object') return value;
    if (depth >= MAX_DEPTH) return TOO_DEEP;
    if (Array.isArray(value)) return value.map((item) => json(item, depth + 1));
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [text(key), json(item, depth + 1)]));
  };

  return { text, json: (value) => json(value) };
}
