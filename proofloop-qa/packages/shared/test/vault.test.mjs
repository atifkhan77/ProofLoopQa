import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import shared from '../index.js';

const { decryptSecret, encryptSecret, isEncrypted, vaultKey, VAULT_CONTEXT } = shared;

beforeEach(() => vi.stubEnv('ENCRYPTION_KEY', 'ab'.repeat(32)));
afterEach(() => vi.unstubAllEnvs());

describe('vault', () => {
  it('encryptSecret_thenDecrypt_returnsOriginalText', () => {
    const stored = encryptSecret('test-fake-token-12345 ✓', VAULT_CONTEXT.jiraToken);
    expect(isEncrypted(stored)).toBe(true);
    expect(stored).not.toContain('test-fake-token');
    expect(decryptSecret(stored, VAULT_CONTEXT.jiraToken)).toBe('test-fake-token-12345 ✓');
  });

  it('encryptSecret_calledTwice_producesDifferentCiphertext', () => {
    expect(encryptSecret('same', 'x')).not.toBe(encryptSecret('same', 'x'));
  });

  it('decryptSecret_withLegacyPlaintext_returnsItUnchanged', () => {
    expect(decryptSecret('plain-value', 'x')).toBe('plain-value');
  });

  it('decryptSecret_withTamperedCiphertext_throws', () => {
    const stored = encryptSecret('value', 'x');
    const last = stored.at(-3) === 'A' ? 'B' : 'A';
    expect(() => decryptSecret(stored.slice(0, -3) + last + stored.slice(-2), 'x')).toThrow();
  });

  it('decryptSecret_withAnotherFieldsContext_throws', () => {
    const stored = encryptSecret('value', VAULT_CONTEXT.jiraToken);
    expect(() => decryptSecret(stored, VAULT_CONTEXT.slackWebhook)).toThrow();
  });

  it('vaultKey_inProductionWithoutKey_throws', () => {
    expect(() => vaultKey({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40) })).toThrow(/ENCRYPTION_KEY/);
  });

  it('vaultKey_withWrongLength_throws', () => {
    expect(() => vaultKey({ ENCRYPTION_KEY: 'c2hvcnQ=' })).toThrow(/32 bytes/);
  });
});
