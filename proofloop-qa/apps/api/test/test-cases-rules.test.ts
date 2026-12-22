import { describe, expect, it } from 'vitest';
import { planTagChanges } from '../src/services/test-cases/bulk.service';
import { sortKeys } from '../src/services/test-cases/sort';
import { bulkTestCaseSchema, createTestCaseSchema, listTestCasesQuerySchema, updateTestCaseSchema } from '../src/validations/test-case.validation';

const row = (tcId: string, priority = 'LOW') => ({ tcId, priority });

describe('sortKeys', () => {
  it('sortKeys_byId_ordersNumbersNaturally', () => {
    expect(sortKeys([row('TC-10'), row('TC-2')], 'tcId', 'asc').map((r) => r.tcId)).toEqual(['TC-2', 'TC-10']);
  });

  it('sortKeys_byPriorityDescending_ordersHighToLowThenUnknown', () => {
    const rows = [row('A', 'LOW'), row('B', 'odd'), row('C', 'HIGH'), row('E', 'MEDIUM'), row('D', 'MEDIUM')];
    expect(sortKeys(rows, 'priority', 'desc').map((r) => r.tcId)).toEqual(['C', 'D', 'E', 'A', 'B']);
  });
});

describe('planTagChanges', () => {
  const rows = [{ id: '1', tcId: 'TC-1', tags: ['a'] }, { id: '2', tcId: 'TC-2', tags: ['a', 'b'] }];

  it('planTagChanges_addExistingTag_skipsUnchangedRows', () => {
    expect(planTagChanges(rows, { action: 'addTags', tags: ['b'] })).toEqual([{ ...rows[0], tags: ['a', 'b'] }]);
  });

  it('planTagChanges_removeTag_keepsOthers', () => {
    expect(planTagChanges(rows, { action: 'removeTags', tags: ['a'] }).map((r) => r.tags)).toEqual([[], ['b']]);
  });
});

describe('schemas', () => {
  const base = { tcId: 'TC-1', title: 't', priority: 'LOW', testType: 'UI', automationStatus: 'MANUAL' };

  it('createSchema_tags_areLowercasedAndUnique', () => {
    expect(createTestCaseSchema.parse({ ...base, tags: [' Smoke', 'smoke', 'v1.2'] }).tags).toEqual(['smoke', 'v1.2']);
  });

  it.each(['a;b', 'a,b', '=x', ' ', 'x'.repeat(31), 'a\nb'])('createSchema_tag %j_isRejected', (tag) => {
    expect(createTestCaseSchema.safeParse({ ...base, tags: [tag] }).success).toBe(false);
  });

  it('updateSchema_withoutVersion_isRejected', () => {
    expect(updateTestCaseSchema.safeParse({ title: 't' }).success).toBe(false);
  });

  it('bulkSchema_201Ids_isRejectedAndRepeatedIdsCountOnce', () => {
    const ids = Array.from({ length: 201 }, (_, i) => String(i));
    expect(bulkTestCaseSchema.safeParse({ action: 'delete', ids }).success).toBe(false);
    expect(bulkTestCaseSchema.parse({ action: 'delete', ids: ['1', '1'] }).ids).toEqual(['1']);
  });

  it('listSchema_repeatedParameter_isRejected', () => {
    expect(listTestCasesQuerySchema.safeParse({ priority: ['HIGH', 'LOW'] }).success).toBe(false);
  });
});
