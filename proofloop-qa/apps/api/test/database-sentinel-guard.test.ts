import { describe, expect, it } from 'vitest';
import { guardQuery } from '../src/services/database-sentinel/query-guard';
import { SqlSyntaxError, tokenize } from '../src/services/database-sentinel/sql-tokenizer';

const kinds = (sql: string) => tokenize(sql).map((token) => token.kind);
const values = (sql: string) => tokenize(sql).map((token) => token.value);

describe('tokenize', () => {
  it('tokenize_wordsAndSymbols_lowerCasesWords', () => {
    expect(values('SELECT Id, 1.5')).toEqual(['select', 'id', ',', '1.5']);
  });

  it.each([
    ["'it''s; -- fine'", ['string']],
    [String.raw`E'a\'; DROP'`, ['string']],
    [String.raw`'a\' x`, ['string', 'word']],
    ['$$ a; b $$', ['string']],
    ['$tag$ $$ ; $tag$', ['string']],
    ['a$b$c', ['word']],
    ['"a""; b"', ['quotedIdentifier']],
    ['/* a /* nested */ ; */ x', ['word']],
    ['-- c ; d\nx', ['word']],
    ['-- c\rx', ['word']],
    ['$1', ['symbol', 'number']],
  ])('tokenize_%s_hasExpectedKinds', (sql, expected) => {
    expect(kinds(sql)).toEqual(expected);
  });

  it('tokenize_continuedEscapeString_keepsEscapeRules', () => {
    // 'b\'; ' continues the E'' string of the line before, so the semicolon is text
    expect(kinds(String.raw`E'a'` + '\n' + String.raw`'b\'; ' x`)).toEqual(['string', 'string', 'word']);
  });

  it('tokenize_quotedIdentifier_unescapesDoubledQuotes', () => {
    expect(values('"a""b"')).toEqual(['a"b']);
  });

  it.each(["'open", '"open', '$$ open', '/* open /* */', String.raw`E'a\'`, 'a\0b', String.raw`U&"\0070g_sleep"(1)`])(
    'tokenize_unterminatedOrUnsupported_%s_throws',
    (sql) => {
      expect(() => tokenize(sql)).toThrow(SqlSyntaxError);
    },
  );
});

describe('guardQuery', () => {
  it.each([
    'SELECT 1',
    'select update, "delete" from t',
    "SELECT 'delete; drop table x' AS note",
    'SELECT count(update) FROM t',
    'SELECT * FROM "grant"',
    'SELECT $$ insert into x; $$',
    'SELECT 1; -- done',
    'SELECT 1 /* ; DROP TABLE x */ ;;',
    'WITH x AS (SELECT 1) SELECT * FROM x',
    'WITH x AS NOT MATERIALIZED (SELECT 1) TABLE x',
    'TABLE users',
    'VALUES (1), (2)',
    '-- comment first\nSELECT 1',
    'EXPLAIN SELECT 1',
    'EXPLAIN ANALYZE VERBOSE SELECT 1',
    'EXPLAIN (ANALYZE, FORMAT JSON) WITH x AS (SELECT 1) SELECT * FROM x',
    "SELECT 'pg_sleep(10)'",
    'SELECT pg_sleep FROM t',
    'SELECT pg_size_pretty(pg_database_size(current_database()))',
  ])('guardQuery_readOnlyQuery_isAccepted: %s', (sql) => {
    expect(guardQuery(sql)).toMatchObject({ ok: true });
  });

  it.each([
    '',
    '-- only a comment',
    ';',
    'EXPLAIN',
    'EXPLAIN (ANALYZE',
    'DROP TABLE users',
    'INSERT INTO t VALUES (1)',
    'COPY t TO PROGRAM \'id\'',
    'DO $$ BEGIN END $$',
    'CALL p()',
    'SET transaction_read_only = off',
    'BEGIN',
    'EXPLAIN ANALYZE DELETE FROM t',
    'EXPLAIN (ANALYZE) UPDATE t SET a = 1',
    'EXPLAIN EXPLAIN SELECT 1',
  ])('guardQuery_otherStatement_isRejected: %s', (sql) => {
    expect(guardQuery(sql)).toMatchObject({ ok: false });
  });

  it.each([
    'SELECT 1; COMMIT; DELETE FROM t',
    'SELECT 1; SELECT 2',
    String.raw`SELECT 'a\'; COMMIT; --'`,
    'SELECT $a$ $b$ $a$; COMMIT',
    'SELECT /* /* */ ; */ 1; ROLLBACK',
    'SELECT 1 -- x\n; COMMIT',
    'SELECT 1 -- x\r; COMMIT',
    'SELECT "a;"; COMMIT',
  ])('guardQuery_secondStatement_isRejected: %s', (sql) => {
    expect(guardQuery(sql)).toEqual({ ok: false, reason: 'only one statement is allowed' });
  });

  it.each([
    'pg_sleep(10)',
    'PG_SLEEP(10)',
    'pg_catalog.pg_sleep_for(\'1 min\')',
    '"pg_sleep"(10)',
    'pg_sleep /* x */ (10)',
    'pg_sleep -- x\n (10)',
    '1,pg_terminate_backend(1)',
    'pg_cancel_backend(1)',
    "pg_read_file('/etc/passwd')",
    "pg_read_binary_file('/etc/passwd')",
    "pg_ls_dir('/')",
    'pg_ls_waldir()',
    "pg_stat_file('x')",
    "lo_export(1, '/tmp/x')",
    "dblink('host=x', 'DELETE FROM t')",
    "dblink_connect('host=x')",
    "set_config('transaction_read_only', 'off', true)",
    'pg_advisory_lock(1)',
    'pg_try_advisory_xact_lock(1)',
    "pg_notify('a', 'b')",
    'pg_reload_conf()',
    "query_to_xml('SELECT pg_sleep(10)', true, false, '')",
    "ts_stat('SELECT pg_sleep(10)')",
  ])('guardQuery_functionWithSideEffects_isRejected: %s', (call) => {
    expect(guardQuery(`SELECT ${call}`)).toMatchObject({ ok: false, reason: expect.stringMatching(/^the function .+ is not allowed$/) });
  });

  it('guardQuery_deniedFunctionInNestedPosition_isRejected', () => {
    expect(guardQuery('SELECT * FROM t WHERE EXISTS (SELECT 1 FROM pg_sleep(9))').ok).toBe(false);
  });

  it.each([
    'WITH x AS (DELETE FROM t RETURNING *) SELECT * FROM x',
    'WITH x AS MATERIALIZED (INSERT INTO t VALUES (1) RETURNING *) SELECT * FROM x',
    'WITH x AS (UPDATE ONLY s.t AS a SET b = 1 RETURNING *) SELECT * FROM x',
    'WITH x AS (/* c */ MERGE INTO t USING s ON true WHEN MATCHED THEN DELETE) SELECT 1',
  ])('guardQuery_writeInsideWith_isRejected: %s', (sql) => {
    expect(guardQuery(sql)).toMatchObject({ ok: false, reason: expect.stringContaining('is not allowed inside WITH') });
  });

  it('guardQuery_closesTheLimitingSubquery_isRejected', () => {
    // The executor wraps the query in "SELECT * FROM (...)"
    expect(guardQuery('SELECT 1) AS a, (SELECT 2')).toEqual({ ok: false, reason: 'parentheses are not balanced' });
  });

  it('guardQuery_trailingSemicolonInsideTextToo_removesOnlyTheTerminator', () => {
    expect(guardQuery("SELECT ';' ; -- end")).toEqual({ ok: true, sql: "SELECT ';' ", isExplain: false });
  });

  it('guardQuery_longAdversarialInput_finishesQuickly', () => {
    const start = performance.now();
    guardQuery(`SELECT ${'-- '.repeat(6000)}`);
    guardQuery(`SELECT ${"E'a'\n".repeat(3000)}`);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
