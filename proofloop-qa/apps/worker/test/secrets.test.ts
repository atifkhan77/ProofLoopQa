import { encryptSecret, VAULT_CONTEXT } from '@proofloop/shared';
import { describe, expect, it } from 'vitest';
import { LogBuffer } from '../src/sandbox/log-buffer';
import { createSecretMasker, decryptVariables } from '../src/secrets';

describe('decryptVariables', () => {
  it('decryptVariables_withEncryptedAndLegacyValues_returnsPlaintext', () => {
    const stored = encryptSecret('test-fake-value', VAULT_CONTEXT.environmentVariable);
    const result = decryptVariables([
      { key: 'NEW', value: stored, isSecret: true },
      { key: 'LEGACY', value: 'plain', isSecret: false },
    ]);
    expect(result.map((v) => v.value)).toEqual(['test-fake-value', 'plain']);
  });

  it('decryptVariables_withForeignCiphertext_namesTheVariableOnly', () => {
    const stored = encryptSecret('test-fake-value', VAULT_CONTEXT.slackWebhook);
    const act = () => decryptVariables([{ key: 'API_TOKEN', value: stored, isSecret: true }]);
    expect(act).toThrow(/API_TOKEN could not be decrypted/);
    expect(act).not.toThrow(stored);
  });
});

describe('createSecretMasker', () => {
  it('mask_withEncodedForms_masksEachForm', () => {
    const secret = 'p@ss "word"/1';
    const masker = createSecretMasker([secret]);
    const text = [secret, encodeURIComponent(secret), JSON.stringify(secret), Buffer.from(secret).toString('base64')].join(' | ');
    expect(masker.mask(text)).toBe('*** | *** | "***" | ***');
  });

  it('mask_withSecretContainingAnother_masksTheLongerOneWhole', () => {
    expect(createSecretMasker(['token', 'token-abc']).mask('x token-abc y')).toBe('x *** y');
  });

  it('mask_withShortSecret_masksOnlyWholeWords', () => {
    expect(createSecretMasker(['42']).mask('pin 42, id 1420')).toBe('pin ***, id 1420');
  });

  it('mask_withoutSecrets_removesCharactersPostgresRejects', () => {
    expect(createSecretMasker(['']).mask('a\0b\ud83d')).toBe('ab\ufffd');
  });
});

describe('LogBuffer', () => {
  it('render_shortLog_isKeptComplete', () => {
    const log = new LogBuffer(80);
    log.line('hello secret-value');
    expect(log.render(createSecretMasker(['secret-value']))).toBe('hello ***\n');
  });

  it('render_truncatedInsideSecrets_leavesNoPartOfThem', () => {
    const log = new LogBuffer(80); // head 10, tail 70
    log.write('head SECRETVALUE');
    log.write('-'.repeat(200));
    log.write(`SECRETVALUE${'x'.repeat(65)}`);
    const text = log.render(createSecretMasker(['SECRETVALUE']));
    expect(text).toBe(`head \n[... output truncated ...]\n${'x'.repeat(65)}`);
  });

  it('render_withHugeSingleChunk_staysWithinTheLimit', () => {
    const log = new LogBuffer(800);
    log.write('y'.repeat(1_000_000));
    expect(log.render(createSecretMasker([])).length).toBeLessThan(900);
  });
});
