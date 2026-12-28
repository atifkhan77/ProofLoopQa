import { encryptSecret, isEncrypted, VAULT_CONTEXT } from '@proofloop/shared';
import { describe, expect, it } from 'vitest';
import { assertSafeConnection, connectionStringError, decryptConnection, driverUrl, encryptConnection } from '../src/services/database-sentinel/connection';
import { hideConnectionDetails, toTargetError } from '../src/services/database-sentinel/driver-errors';
import { TargetError } from '../src/services/database-sentinel/errors';
import { buildResult, parseLosslessJson } from '../src/services/database-sentinel/result';

const URL_WITH_LOGIN = 'postgresql://qa_reader:p%40ss-test-only@db.example.com:5432/orders';

describe('connection', () => {
  it('encryptConnection_roundTrip_returnsOriginal', () => {
    const stored = encryptConnection(URL_WITH_LOGIN);
    expect(isEncrypted(stored)).toBe(true);
    expect(decryptConnection(stored)).toBe(URL_WITH_LOGIN);
  });

  it('decryptConnection_legacyPlaintext_isReturnedUnchanged', () => {
    expect(decryptConnection(URL_WITH_LOGIN)).toBe(URL_WITH_LOGIN);
  });

  it('decryptConnection_ciphertextOfAnotherField_throwsTargetError', () => {
    expect(() => decryptConnection(encryptSecret(URL_WITH_LOGIN, VAULT_CONTEXT.jiraToken))).toThrow(TargetError);
  });

  it.each(['mysql://a@b/c', 'postgres://', 'postgresql://u:p@h:port/db', 'postgresql:///db', `${URL_WITH_LOGIN}?host=10.0.0.1`, `${URL_WITH_LOGIN}?hostaddr=10.0.0.1`])(
    'connectionStringError_%s_isRejected',
    (value) => {
      expect(connectionStringError(value)).not.toBeNull();
    },
  );

  it('driverUrl_legacyUrlWithDangerousParameters_keepsOnlyAllowedOnes', () => {
    const url = new URL(driverUrl(`${URL_WITH_LOGIN}?host=10.0.0.1&sslcert=/etc/passwd&connection_limit=99&schema=app&sslmode=require`));
    expect(Object.fromEntries(url.searchParams)).toEqual({ schema: 'app', sslmode: 'require', connection_limit: '1', connect_timeout: '5', socket_timeout: '10' });
  });

  it.each(['postgres://u:p@127.0.0.1/db', 'postgres://u:p@[::1]/db', 'postgres://u:p@169.254.169.254/db'])(
    'assertSafeConnection_%s_isRejected',
    async (value) => {
      await expect(assertSafeConnection(value)).rejects.toThrow('Database host must be a public address');
    },
  );
});

describe('toTargetError', () => {
  const raw = (code: string, message: string) => ({ code: 'P2010', message: 'x', meta: { code, message } });

  it('toTargetError_queryError_keepsTheServerMessage', () => {
    const error = toTargetError(raw('42P01', 'ERROR: relation "x" does not exist'), URL_WITH_LOGIN);
    expect(error).toMatchObject({ message: 'Query failed: relation "x" does not exist', isConnectionProblem: false });
  });

  it.each([
    new Error("Can't reach database server at `db.example.com:5432`"),
    new Error('Authentication failed against database server, the provided database credentials for `qa_reader` are not valid.'),
    new Error('Database `orders` does not exist'),
    raw('28P01', 'password authentication failed for user "qa_reader"'),
    raw('42501', 'permission denied for user qa_reader on db.example.com with p@ss-test-only, p%40ss-test-only, orders'),
    raw('N/A', 'internal qa_reader'),
    undefined,
  ])('toTargetError_errorNamingTheConnection_revealsNothing: %s', (error) => {
    expect(toTargetError(error, URL_WITH_LOGIN).message).not.toMatch(/qa_reader|test-only|example\.com|orders|5432/);
  });

  it('hideConnectionDetails_shortUserName_replacesWholeWordsOnly', () => {
    expect(hideConnectionDetails('a table as "a"', 'postgres://a:b@c/d')).toBe('[hidden] table as "[hidden]"');
  });
});

describe('result', () => {
  it('parseLosslessJson_numbersBeyondDoublePrecision_becomeStrings', () => {
    const text = String.raw`{"id":9007199254740993,"n":1,"price":1.50,"f":1.5,"t":"9007199254740993 \" 1.50","j":[12345678901234567890]}`;
    expect(parseLosslessJson(text)).toEqual({ id: '9007199254740993', n: 1, price: '1.50', f: 1.5, t: '9007199254740993 " 1.50', j: ['12345678901234567890'] });
  });

  it('parseLosslessJson_largeString_isHandled', () => {
    expect(parseLosslessJson(JSON.stringify({ a: 'x\\"'.repeat(200_000) }))).toHaveProperty('a');
  });

  const row = (n: number) => ({ body: `{"n":${n}}`, keys: 1 });

  it('buildResult_oneRowOverTheLimit_isTruncated', () => {
    expect(buildResult([row(1), row(2), row(3)], 2)).toEqual({ fields: ['n'], rows: [{ n: 1 }, { n: 2 }], truncated: true });
  });

  it('buildResult_rowOverTheSizeLimit_isTruncated', () => {
    expect(buildResult([row(1), { body: null, keys: 1 }], 5)).toMatchObject({ rows: [{ n: 1 }], truncated: true });
  });

  it('buildResult_duplicateColumnNames_throwsInsteadOfLosingData', () => {
    expect(() => buildResult([{ body: '{"a":1,"a":2}', keys: 2 }], 5)).toThrow(/same name/);
  });
});
