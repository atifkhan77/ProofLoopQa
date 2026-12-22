import { encryptSecret, isEncrypted, VAULT_CONTEXT } from '@proofloop/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findRawCredentials } from '../src/services/api-intelligence/credential-warnings';
import { auditableUrl, decryptVariables, movesSecrets, toStoredValue } from '../src/services/api-intelligence/environment-secrets';
import { createMasker } from '../src/services/api-intelligence/masking';
import { toExecutionView } from '../src/services/api-intelligence/execution-view';
import { resolveRequest } from '../src/utils/variables';

afterEach(() => vi.restoreAllMocks());

describe('createMasker', () => {
  const secret = 'p@ss word/123';
  const masker = createMasker([secret]);

  it.each([
    ['raw', `token=${secret};`],
    ['URL encoded', encodeURIComponent(secret)],
    ['form encoded', 'p%40ss+word%2F123'],
    ['base64', Buffer.from(secret).toString('base64')],
    ['whole value', secret],
  ])('echoed_%s_isMasked', (_name, value) => {
    const masked = masker.text(value);
    expect(masked).toContain('********');
    expect(masked).not.toContain(value);
  });

  it('nestedJson_keysAndValuesMasked_otherValuesUntouched', () => {
    const result = masker.json({ a: [secret, 1, false, null], [secret]: 'x', ok: 'text' });
    expect(result).toEqual({ a: ['********', 1, false, null], '********': 'x', ok: 'text' });
  });

  it('numericSecret_returnedAsNumber_isMasked', () => {
    expect(createMasker(['123456']).json({ pin: 123456, other: 12345 })).toEqual({ pin: '********', other: 12345 });
  });

  it('shortSecret_masksWholeValuesOnly', () => {
    expect(createMasker(['a1']).json(['a1', 'data1'])).toEqual(['********', 'data1']);
  });

  it('overlappingSecrets_longestIsMaskedCompletely', () => {
    expect(createMasker(['abcd', 'abcd-efgh']).text('abcd-efgh')).toBe('********');
    expect(createMasker(['abcd', 'abcd-efgh']).text('x abcd-efgh')).toBe('x ********');
  });

  it('valuesPostgresRejects_areReplaced', () => {
    expect(createMasker([]).json({ a: 'x\u0000y', b: '\ud800' })).toEqual({ a: 'x\uFFFDy', b: '\uFFFD' });
    expect(createMasker([]).text('emoji 😀')).toBe('emoji 😀');
  });

  it('extremelyDeepValue_isCutInsteadOfOverflowing', () => {
    const deep = JSON.parse('['.repeat(100_000) + ']'.repeat(100_000));
    expect(JSON.stringify(createMasker([]).json(deep))).toContain('nested too deeply');
  });
});

describe('environment secrets', () => {
  it('secretValue_isEncrypted_plainValueIsNot', () => {
    expect(isEncrypted(toStoredValue('s3cret', true))).toBe(true);
    expect(toStoredValue('42', false)).toBe('42');
  });

  it('decryptVariables_readsEncryptedAndLegacyPlaintext', () => {
    const stored = [
      { key: 'NEW', value: toStoredValue('fresh', true), isSecret: true },
      { key: 'OLD', value: 'legacy', isSecret: true },
      { key: 'PLAIN', value: 'enc:v1:not-a-secret', isSecret: false },
    ];
    expect(decryptVariables(stored, new Set()).map((v) => v.value)).toEqual(['fresh', 'legacy', 'enc:v1:not-a-secret']);
  });

  it('undecryptableSecret_failsOnlyWhenReferenced', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // Encrypted for another field: authentication fails, exactly as with a changed key.
    const broken = [{ key: 'BAD', value: encryptSecret('x', VAULT_CONTEXT.jiraToken), isSecret: true }];
    expect(decryptVariables(broken, new Set())).toEqual([]);
    expect(() => decryptVariables(broken, new Set(['BAD']))).toThrow('Secret variable {{BAD}} cannot be decrypted');
  });

  it.each([
    ['https://a.example/v1', 'https://a.example/v2', 1, false],
    ['https://a.example', 'https://evil.example', 1, true],
    ['https://a.example', 'http://a.example', 1, true],
    ['https://a.example', null, 1, true], // clearing first would allow the move in two steps
    [null, 'https://evil.example', 1, true],
    ['https://a.example', 'https://b.example', 0, false],
  ])('movesSecrets_%s_to_%s_with%iSecrets_is%s', (from, to, count, expected) => {
    expect(movesSecrets(from, to, count)).toBe(expected);
  });

  it('auditableUrl_dropsCredentials', () => {
    expect(auditableUrl('https://user:pw@a.example/v1?key=1')).toBe('https://a.example/v1');
  });

  it('secret_isNotSentOverHttp_whenBaseUrlIsHttps', () => {
    const parts = { endpoint: 'http://a.example/x', headers: { k: '{{S}}' }, queryParams: {}, auth: null, body: null };
    const environment = { name: 'QA', baseUrl: 'https://a.example', variables: [{ key: 'S', value: 'v', isSecret: true }] };
    expect(() => resolveRequest(parts, environment)).toThrow("can only be sent to the environment's base URL host");
    expect(resolveRequest({ ...parts, endpoint: 'https://a.example/x' }, environment).usesSecrets).toBe(true);
  });
});

describe('findRawCredentials', () => {
  it('literalCredentials_areReportedByFieldName_neverByValue', () => {
    const warnings = findRawCredentials({
      endpoint: 'https://bob:raw1@a.example/x?api_key=raw2&page=1',
      headers: { 'X-API-Key': 'raw3', Accept: 'application/json' },
      queryParams: { access_token: 'raw4' },
      auth: { type: 'bearer', token: 'raw5' },
    });
    expect(warnings.map((w) => w.field)).toEqual([
      'Auth token',
      'Header X-API-Key',
      'Query parameter access_token',
      'Endpoint user info',
      'Endpoint parameter api_key',
    ]);
    expect(JSON.stringify(warnings)).not.toMatch(/raw\d/);
  });

  it('references_emptyPassword_andNoAuth_giveNoWarning', () => {
    expect(
      findRawCredentials({
        endpoint: '{{baseUrl}}/x?token={{T}}',
        headers: { Authorization: 'Bearer {{API_TOKEN}}' },
        queryParams: {},
        auth: { type: 'basic', username: 'ada', password: '' },
      }),
    ).toEqual([]);
  });
});

describe('toExecutionView', () => {
  it('viewer_seesOutcomeButNoResponseContent', () => {
    const execution = {
      status: 'FAILED',
      errorMessage: "got 'Ada'",
      responseBody: 0,
      responseHeaders: { a: 'Ada' },
      assertionResults: [{ type: 'body', target: 'body $', expected: 'x', actual: 'Ada', passed: false }],
    };
    const view = toExecutionView(execution, 'VIEWER');
    expect(JSON.stringify(view)).not.toContain('Ada');
    expect(view.responseBody).toEqual({ _redacted: 'Response body hidden for VIEWER role' });
    expect(toExecutionView(execution, 'QA_ENGINEER')).toBe(execution);
  });
});
