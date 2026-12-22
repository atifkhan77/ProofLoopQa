import { decryptSecret, VAULT_CONTEXT } from '@proofloop/shared';

export const MASK = '***';

export interface StoredVariable {
  key: string;
  value: string;
  isSecret: boolean;
}

/** Decrypts environment variables. The error names the variable, never its stored value. */
export function decryptVariables(variables: StoredVariable[]): StoredVariable[] {
  return variables.map((variable) => {
    try {
      return { ...variable, value: decryptSecret(variable.value, VAULT_CONTEXT.environmentVariable) };
    } catch {
      throw new Error(`Environment variable ${variable.key} could not be decrypted. Check ENCRYPTION_KEY on the worker, or save the variable again.`);
    }
  });
}

/** Values below this length are masked only as whole words: "1" must not blank every digit. */
const MIN_SUBSTRING_LENGTH = 4;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The forms in which a value commonly shows up in URLs, JSON and basic-auth headers. */
function encodedForms(secret: string): string[] {
  return [
    secret,
    encodeURIComponent(secret),
    JSON.stringify(secret).slice(1, -1),
    Buffer.from(secret, 'utf8').toString('base64'),
  ];
}

function toPattern(value: string): string {
  const escaped = escapeRegExp(value);
  return value.length >= MIN_SUBSTRING_LENGTH ? escaped : `(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`;
}

export interface SecretMasker {
  /** Masks secrets and drops characters that Postgres cannot store (NUL, lone surrogates). */
  mask(text: string): string;
  /** Text cut off at its end: also drops a secret's leading part left at the cut. */
  maskCutEnd(text: string): string;
  /** Text cut off at its start: also drops a secret's trailing part left at the cut. */
  maskCutStart(text: string): string;
}

export function createSecretMasker(secrets: readonly string[]): SecretMasker {
  // Longest first, so a secret that contains another one is masked as a whole.
  const values = [...new Set(secrets.filter(Boolean).flatMap(encodedForms))].sort((a, b) => b.length - a.length);
  const pattern = values.length > 0 ? new RegExp(values.map(toPattern).join('|'), 'g') : null;
  const storable = (text: string) => Buffer.from(text.replaceAll('\0', ''), 'utf8').toString('utf8');
  const mask = (text: string) => storable(pattern ? text.replace(pattern, MASK) : text);

  /** Length of the longest partial secret touching the cut. */
  const partialLength = (touches: (value: string, length: number) => boolean) => {
    let longest = 0;
    for (const value of values) {
      for (let length = value.length - 1; length > longest; length--) {
        if (touches(value, length)) longest = length;
      }
    }
    return longest;
  };

  return {
    mask,
    maskCutEnd(text) {
      const masked = mask(text);
      return masked.slice(0, masked.length - partialLength((value, length) => masked.endsWith(value.slice(0, length))));
    },
    maskCutStart(text) {
      const masked = mask(text);
      return masked.slice(partialLength((value, length) => masked.startsWith(value.slice(-length))));
    },
  };
}
