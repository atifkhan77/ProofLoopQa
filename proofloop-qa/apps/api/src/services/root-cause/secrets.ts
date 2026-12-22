import { REDACTED } from '../../utils/redact';

/**
 * Masks credentials in free text. The worker already masks the variables it knows; this catches what
 * the application under test or a person wrote into the text. Every quantifier is bounded or runs
 * over a character class that cannot restart inside itself, so the cost stays linear.
 */
const NAME = '(?:token|secret|passw(?:or)?d|passphrase|api[-_]?key|access[-_]?key|private[-_]?key|credentials?|session[-_]?id)';
const ASSIGNED = new RegExp(
  `(${NAME}[\\w-]{0,40}(?:\\\\?["'])?[ \\t]{0,3}[:=][ \\t]{0,3})(\\\\?"[^"\\n]{0,500}"|'[^'\\n]{0,500}'|[^\\s"',;&]+)`,
  'gi',
);

const RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----[\s\S]{0,8000}?(?:-----END [A-Z ]{0,30}PRIVATE KEY-----|$)/g, REDACTED],
  [/(authorization(?:\\?["'])?[ \t]{0,3}[:=][ \t]{0,3}(?:\\?["'])?)[^\n"'\\]+/gi, `$1${REDACTED}`],
  [/\b(bearer)[ \t]{1,3}[\w.~+/=-]{8,}/gi, `$1 ${REDACTED}`],
  [/(?<![\w-])eyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g, REDACTED],
  [/((?:set-)?cookie["']?[ \t]{0,3}[:=][ \t]{0,3})[^\n]+/gi, `$1${REDACTED}`],
  [/(:\/\/)[^\s/@:"']{1,200}:[^\s/@"']{1,200}@/g, `$1${REDACTED}@`],
  [/(hooks\.slack\.com\/(?:services|workflows)\/)[\w/-]+/gi, `$1${REDACTED}`],
  [/(?<![\w-])(?:sk-|sk_live_|sk_test_|gh[pousr]_|github_pat_|glpat-|xox[abeoprs]-|plf_|npm_)[\w-]{8,}/g, REDACTED],
  [/(?<!\w)(?:AKIA|ASIA)[0-9A-Z]{16}(?!\w)/g, REDACTED],
  // Playwright prints typed text in its call log: fill("hunter2").
  [/\b((?:fill|type|pressSequentially)\()(?:"[^"\n]{0,500}"|'[^'\n]{0,500}')/g, `$1"${REDACTED}"`],
  [ASSIGNED, `$1${REDACTED}`],
];

export const maskSecrets = (text: string): string => RULES.reduce((masked, [pattern, replacement]) => masked.replace(pattern, replacement), text);

const EMAIL = /(?<![\w.+-])[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,5}/g;

/** For text that leaves the system: personal addresses are of no use to a model. */
export const maskForModel = (text: string): string => maskSecrets(text).replace(EMAIL, '[email]');
