import { describe, expect, it } from 'vitest';
import { JsonSchemaError, parseJsonSchema, validateJsonSchema } from '../src/services/api-intelligence/json-schema';
import { describeFailure, evaluateAllAssertions, evaluateAssertions } from '../src/utils/assertions';
import { assertionSchema, type Assertion } from '../src/validations/api-intelligence.validation';

const userSchema = {
  type: 'object',
  required: ['id', 'role'],
  properties: {
    id: { type: 'integer' },
    role: { enum: ['ADMIN', 'VIEWER'] },
    tags: { type: 'array', items: { type: 'string' } },
    note: { type: ['string', 'null'] },
  },
};

describe('validateJsonSchema', () => {
  it('matchingValue_returnsNoErrors', () => {
    const value = { id: 1, role: 'ADMIN', tags: ['a'], note: null, extra: true };
    expect(validateJsonSchema(parseJsonSchema(userSchema), value)).toEqual([]);
  });

  it.each([
    [{ id: 1.5, role: 'ADMIN' }, '$.id: expected integer, got number'],
    [{ id: 1, role: 'ROOT' }, '$.role: value is not one of the allowed values'],
    [{ id: 1 }, '$.role: required property is missing'],
    [{ id: 1, role: 'ADMIN', tags: ['a', 2] }, '$.tags[1]: expected string, got number'],
    [[], '$: expected object, got array'],
    [null, '$: expected object, got null'],
    [undefined, '$: expected object, got nothing'],
  ])('violation_%j_isLocated', (value, message) => {
    expect(validateJsonSchema(parseJsonSchema(userSchema), value)).toContain(message);
  });

  it('requiredProperty_inheritedFromPrototype_isMissing', () => {
    expect(validateJsonSchema(parseJsonSchema({ required: ['toString'] }), {})).toEqual(['$.toString: required property is missing']);
  });

  it('manyViolations_areCapped', () => {
    const value = Array.from({ length: 100 }, () => 1);
    expect(validateJsonSchema(parseJsonSchema({ items: { type: 'string' } }), value)).toHaveLength(5);
  });

  it('enumWithObjects_comparesByValue', () => {
    expect(validateJsonSchema(parseJsonSchema({ enum: [{ a: [1] }] }), { a: [1] })).toEqual([]);
  });

  it('missingValue_neverPassesAnEmptySchema', () => {
    expect(validateJsonSchema({}, undefined)).toEqual(['$: value is missing']);
  });
});

describe('parseJsonSchema', () => {
  it('unsupportedKeyword_isRejectedInsteadOfIgnored', () => {
    const parse = () => parseJsonSchema({ properties: { a: { type: 'string', minLength: 3 } } });
    expect(parse).toThrow('$.a: "minLength" is not supported');
  });

  it('annotations_areDropped', () => {
    expect(parseJsonSchema({ $schema: 'x', title: 't', type: 'string' })).toEqual({ type: 'string' });
  });

  it.each([[[]], ['x'], [{ type: 'float' }], [{ required: 'id' }], [{ enum: [] }], [{ items: [] }]])('malformed_%j_throws', (schema) => {
    expect(() => parseJsonSchema(schema)).toThrow(JsonSchemaError);
  });

  it('veryDeepSchema_isRejectedWithoutStackOverflow', () => {
    let schema: object = {};
    for (let i = 0; i < 50_000; i++) schema = { items: schema };
    expect(() => parseJsonSchema(schema)).toThrow('nested too deeply');
  });
});

describe('assertion rules', () => {
  const response = { status: 200, headers: { 'set-cookie': 'sid=abc', 'x-a': '1' }, data: { id: 1, name: 'Ada' }, responseTime: 12 };

  it('matchesSchemaRule_isNormalised_andLimitedToBodies', () => {
    const rule = { type: 'body', operator: 'matches_schema', schema: { type: 'object', title: 'User' } };
    expect(assertionSchema.parse(rule)).toEqual({ type: 'body', path: '$', operator: 'matches_schema', schema: { type: 'object' } });
    expect(assertionSchema.safeParse({ ...rule, type: 'header', path: 'x' }).success).toBe(false);
    expect(assertionSchema.safeParse({ ...rule, schema: undefined }).success).toBe(false);
  });

  it('evaluateAll_reportsEveryRule_whileFirstFailureStaysTheHeadline', () => {
    const rules: Assertion[] = [
      { type: 'status', operator: 'equals', value: 200, dataType: 'number' },
      { type: 'body', path: '$.name', operator: 'equals', value: 'Bob', dataType: 'string' },
      { type: 'body', path: '$', operator: 'matches_schema', schema: { required: ['email'] } },
    ];

    const results = evaluateAllAssertions(rules, response);
    const first = evaluateAssertions(rules, response);

    expect(results.map((r) => r.passed)).toEqual([true, false, false]);
    expect(results[0]).toEqual({ type: 'status', target: 'status', expected: "equals '200' (number)", actual: '200', passed: true });
    expect(results[2].actual).toBe('$.email: required property is missing');
    expect(first.passed === false && describeFailure(first.failedAssertion)).toBe(
      "Assertion failed on [body $.name]: expected equals 'Bob' (string) but got 'Ada'",
    );
  });

  it('sensitiveHeader_actualValueIsNotRepeated_andLongValuesAreCut', () => {
    const [cookie, body] = evaluateAllAssertions(
      [
        { type: 'header', path: 'Set-Cookie', operator: 'contains', value: 'sid', dataType: 'string' },
        { type: 'body', path: '$', operator: 'contains', value: 'x', dataType: 'string' },
      ],
      { ...response, data: 'x'.repeat(10_000) },
    );
    expect(cookie).toMatchObject({ passed: true, actual: '********' });
    expect(body.actual.length).toBeLessThan(600);
  });
});
