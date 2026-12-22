import { describe, expect, it, vi } from 'vitest';
import { runCheck } from '../src/services/database-sentinel/check-runner';
import { buildCheck, quoteIdentifier, type CheckTemplate } from '../src/services/database-sentinel/check-templates';
import { TargetError } from '../src/services/database-sentinel/errors';
import type { TargetDatabase } from '../src/services/database-sentinel/executor';
import { evaluateRowCount, evaluateScalar, scalarEquals } from '../src/services/database-sentinel/expectations';
import { guardQuery } from '../src/services/database-sentinel/query-guard';
import { buildVerifiedCheck, groupByTable } from '../src/services/database-sentinel/schema-browser';
import { checkSchema } from '../src/validations/database-sentinel.validation';

const rows = (count: number, capped = false) => ({ count, capped });
const oneRow = (row: Record<string, unknown>) => ({ rows: [row], truncated: false });

/** In-memory stand-in for the target database. */
const fakeTarget = (overrides: Partial<TargetDatabase> = {}): TargetDatabase => ({
  select: vi.fn(async () => ({ fields: [], rows: [], truncated: false })),
  explain: vi.fn(async () => ({ fields: [], rows: [], truncated: false })),
  count: vi.fn(async () => rows(0)),
  ...overrides,
});

describe('evaluateRowCount', () => {
  it.each([
    ['NO_ROWS', rows(0), null, 'PASSED'],
    ['NO_ROWS', rows(3), null, 'FAILED'],
    ['HAS_ROWS', rows(1, true), null, 'PASSED'],
    ['HAS_ROWS', rows(0), null, 'FAILED'],
    ['ROW_COUNT_EQUALS', rows(5), '5', 'PASSED'],
    ['ROW_COUNT_EQUALS', rows(4), '5', 'FAILED'],
    ['ROW_COUNT_EQUALS', rows(5), 'five', 'ERROR'],
    ['ROW_COUNT_EQUALS', rows(5), null, 'ERROR'],
  ] as const)('evaluateRowCount_%s_%o_expected_%s_is_%s', (expectation, found, expected, status) => {
    expect(evaluateRowCount(expectation, found, expected).status).toBe(status);
  });

  it('evaluateRowCount_cappedCount_saysMoreThan', () => {
    expect(evaluateRowCount('NO_ROWS', rows(1000, true), null).message).toBe('Expected no rows, found more than 1000 rows');
  });
});

describe('evaluateScalar', () => {
  it.each([
    ['5', '5.00', true],
    ['-0', '0', true],
    ['007', '7', true],
    ['9007199254740993', '9007199254740992', false],
    ['0.1', '0.10000000000000000001', false],
    ['abc', 'ABC', false],
    ['', '', true],
    ['', '0', false],
  ])('scalarEquals_%s_%s_is_%s', (actual, expected, equal) => {
    expect(scalarEquals(actual, expected)).toBe(equal);
  });

  it.each([
    [oneRow({ n: 5 }), '5', 'PASSED'],
    [oneRow({ ok: true }), 'true', 'PASSED'],
    [oneRow({ n: null }), 'NULL', 'FAILED'],
    [oneRow({ a: 1, b: 2 }), '1', 'ERROR'],
    [{ rows: [], truncated: false }, '1', 'ERROR'],
    [{ rows: [{ a: 1 }, { a: 1 }], truncated: false }, '1', 'ERROR'],
    [{ rows: [], truncated: true }, '1', 'ERROR'],
  ])('evaluateScalar_%o_expected_%s_is_%s', (result, expected, status) => {
    expect(evaluateScalar(result, expected).status).toBe(status);
  });
});

describe('runCheck', () => {
  it('runCheck_targetError_isErrorNotFailed', async () => {
    const target = fakeTarget({ count: vi.fn().mockRejectedValue(new TargetError('Query failed: no such table')) });
    const outcome = await runCheck(target, { query: 'SELECT 1', expectation: 'NO_ROWS', expected: null });
    expect(outcome).toMatchObject({ status: 'ERROR', message: 'Query failed: no such table', isConnectionProblem: false });
  });

  it('runCheck_storedQueryNoLongerAllowed_neverReachesTheTarget', async () => {
    const target = fakeTarget();
    const outcome = await runCheck(target, { query: 'DELETE FROM t', expectation: 'NO_ROWS', expected: null });
    expect(outcome.status).toBe('ERROR');
    expect(target.count).not.toHaveBeenCalled();
  });

  it('runCheck_programmingError_isNotSwallowed', async () => {
    const target = fakeTarget({ count: vi.fn().mockRejectedValue(new TypeError('bug')) });
    await expect(runCheck(target, { query: 'SELECT 1', expectation: 'HAS_ROWS', expected: null })).rejects.toThrow(TypeError);
  });

  it('runCheck_measuresDuration_withInjectedClock', async () => {
    const now = vi.fn().mockReturnValueOnce(100).mockReturnValueOnce(142);
    const outcome = await runCheck(fakeTarget(), { query: 'SELECT 1', expectation: 'NO_ROWS', expected: null }, now);
    expect(outcome).toMatchObject({ status: 'PASSED', durationMs: 42 });
  });
});

describe('check templates', () => {
  const evil = 'x"; DROP TABLE users; --';
  const templates: CheckTemplate[] = [
    { kind: 'ORPHANED_ROWS', source: { schema: 'public', table: evil, column: evil }, parent: { schema: evil, table: 'p', column: 'id' } },
    { kind: 'DUPLICATES', source: { schema: 'public', table: evil, columns: ['a', evil] } },
    { kind: 'MISSING_VALUES', source: { schema: 'public', table: 'T', column: evil } },
  ];

  it('quoteIdentifier_embeddedQuote_isDoubled', () => {
    expect(quoteIdentifier('a"b')).toBe('"a""b"');
  });

  it.each(templates)('buildCheck_$kind_hostileNamesStayIdentifiers', (template) => {
    expect(guardQuery(buildCheck(template).query)).toMatchObject({ ok: true });
  });

  it('buildVerifiedCheck_unknownColumn_isReported', async () => {
    const target = fakeTarget({ select: vi.fn(async () => ({ fields: ['column'], rows: [{ column: 'id' }], truncated: false })) });
    const template: CheckTemplate = { kind: 'DUPLICATES', source: { schema: 'public', table: 'users', columns: ['id', 'nope'] } };
    expect(await buildVerifiedCheck(target, template)).toEqual({ missing: 'public.users.nope' });
    expect(target.select).toHaveBeenCalledTimes(1);
  });

  it('groupByTable_rowsOfTwoTables_areGrouped', () => {
    const row = { schema: 'public', table_type: 'BASE TABLE', data_type: 'text', nullable: false };
    const tables = groupByTable([
      { ...row, table: 'a', column: 'id' },
      { ...row, table: 'a', column: 'name' },
      { ...row, table: 'v', column: 'id', table_type: 'VIEW' },
    ]);
    expect(tables.map(({ table, type, columns }) => [table, type, columns.length])).toEqual([['a', 'TABLE', 2], ['v', 'VIEW', 1]]);
  });
});

describe('checkSchema', () => {
  const valid = { name: ' Orphans ', query: 'SELECT 1', expectation: 'NO_ROWS' };

  it('checkSchema_noRowsWithLeftoverValue_dropsIt', () => {
    expect(checkSchema.parse({ ...valid, expected: '5' })).toMatchObject({ name: 'Orphans', description: null, expected: null });
  });

  it.each([
    [{ query: 'DELETE FROM t' }, 'query'],
    [{ query: 'EXPLAIN SELECT 1' }, 'query'],
    [{ expectation: 'ROW_COUNT_EQUALS', expected: '-1' }, 'expected'],
    [{ expectation: 'SCALAR_EQUALS' }, 'expected'],
    [{ expectation: 'SOMETHING' }, 'expectation'],
    [{ name: '  ' }, 'name'],
  ])('checkSchema_%o_isRejectedOn_%s', (change, field) => {
    const result = checkSchema.safeParse({ ...valid, ...change });
    expect(result.error?.flatten().fieldErrors).toHaveProperty(field);
  });
});
