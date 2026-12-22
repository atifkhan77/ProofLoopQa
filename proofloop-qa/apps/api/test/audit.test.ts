import { describe, expect, it } from 'vitest';
import { diffFields, redactDetails } from '../src/services/audit.service';

describe('audit details', () => {
  it('redactDetails_withNestedCredentials_masksThem', () => {
    const result = redactDetails({ name: 'x', changes: { jiraApiToken: { from: 'a', to: 'b' } }, list: [{ password: 'p' }] });
    expect(result).toEqual({ name: 'x', changes: { jiraApiToken: '********' }, list: [{ password: '********' }] });
  });

  it('diffFields_withOneChangedField_returnsOnlyThatField', () => {
    expect(diffFields({ a: 1, b: 2 }, { a: 1, b: 3 }, ['a', 'b'])).toEqual({ b: { from: 2, to: 3 } });
  });
});
