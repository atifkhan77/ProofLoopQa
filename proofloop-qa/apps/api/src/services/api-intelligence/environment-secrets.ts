import { decryptSecret, encryptSecret, VAULT_CONTEXT } from '@proofloop/shared';
import { InvalidEndpointError } from '../../utils/ssrf-guard';

export interface StoredVariable {
  key: string;
  value: string;
  isSecret: boolean;
}

/** Column value for a variable: secrets are encrypted, other values stay readable. */
export const toStoredValue = (value: string, isSecret: boolean): string =>
  isSecret ? encryptSecret(value, VAULT_CONTEXT.environmentVariable) : value;

/**
 * Decrypts for the execution path only. A secret that cannot be decrypted (the key was changed)
 * stops the run only when the request uses it.
 */
export function decryptVariables(variables: readonly StoredVariable[], referenced: ReadonlySet<string>): StoredVariable[] {
  return variables.flatMap((variable) => {
    if (!variable.isSecret) return [variable];
    try {
      return [{ ...variable, value: decryptSecret(variable.value, VAULT_CONTEXT.environmentVariable) }];
    } catch (error) {
      if (referenced.has(variable.key)) {
        throw new InvalidEndpointError(`Secret variable {{${variable.key}}} cannot be decrypted. Set its value again.`);
      }
      console.error(`[api-intelligence] secret variable ${variable.key} cannot be decrypted: ${(error as Error).message}`);
      return [];
    }
  });
}

const originOf = (baseUrl: string | null): string | null => (baseUrl ? new URL(baseUrl).origin : null);

/** Base URL for the audit trail: without user info and query, which can hold credentials. */
export function auditableUrl(baseUrl: string | null): string | null {
  if (!baseUrl) return null;
  const { origin, pathname } = new URL(baseUrl);
  return origin + pathname;
}

/**
 * Secrets may only be sent to the base URL host. Moving that host while secrets exist would let
 * any writer redirect them to a server of their own and read them there.
 */
export function movesSecrets(currentBaseUrl: string | null, nextBaseUrl: string | null, secretCount: number): boolean {
  return secretCount > 0 && originOf(currentBaseUrl) !== originOf(nextBaseUrl);
}
