import { describe, expect, it } from 'vitest';
import { automationClass, describeDelete, optionLabel, sumUsage, upperLabel } from '@/components/test-cases/labels';
import { readFilter, readPage, toQuery, withParam } from '@/components/test-cases/list-params';
import { parseTags, toCreateData, toForm, toUpdateData } from '@/components/test-cases/test-case-form';
import type { TestCase } from '@/lib/api/test-cases';

const stored: TestCase = {
  id: '1', tcId: 'TC-1', title: 'Login', description: null, preconditions: 'x', testData: null, priority: 'HIGH', testType: 'UI',
  automationStatus: 'MANUAL', projectId: 'p', requirementId: 'r', tags: ['smoke'], createdAt: 'c', updatedAt: 'v1',
  steps: [{ id: 's1', stepNumber: 1, action: 'a', expectedResult: 'b' }],
};

describe('test case form', () => {
  it('toUpdateData_untouchedForm_returnsNull', () => {
    expect(toUpdateData(stored, toForm(stored))).toBeNull();
  });

  it('toUpdateData_changedFields_sendsOnlyThoseAndTheVersion', () => {
    const form = { ...toForm(stored), title: 'New', preconditions: '', requirementId: '', tags: 'smoke, New' };
    expect(toUpdateData(stored, form)).toEqual({ title: 'New', preconditions: '', requirementId: '', tags: ['smoke', 'new'], updatedAt: 'v1' });
  });

  it('toUpdateData_unsupportedStoredEnumUntouched_isNotSent', () => {
    const legacy = { ...stored, testType: 'MANUAL' } as unknown as TestCase;
    expect(toUpdateData(legacy, { ...toForm(legacy), title: 'New' })).toEqual({ title: 'New', updatedAt: 'v1' });
  });

  it('toUpdateData_reorderedSteps_sendsWholeList', () => {
    const two = [{ action: 'b', expectedResult: '2' }, { action: 'a', expectedResult: 'b' }];
    expect(toUpdateData(stored, { ...toForm(stored), steps: two })?.steps).toEqual(two);
  });

  it('toCreateData_emptyOptionalFields_areOmitted', () => {
    const data = toCreateData({ ...toForm(), tcId: 'TC-2', title: 't' });
    expect(JSON.parse(JSON.stringify(data))).not.toHaveProperty('description');
    expect(data.requirementId).toBeUndefined();
  });

  it('parseTags_mixedSeparatorsAndCase_returnsUniqueLowercase', () => {
    expect(parseTags(' Smoke, login; smoke ,, ')).toEqual(['smoke', 'login']);
  });
});

describe('labels', () => {
  it('labels_unknownOrMissingValue_doNotThrow', () => {
    expect(upperLabel('NOT_YET_AUTOMATED')).toBe('NOT YET AUTOMATED');
    expect(upperLabel(null)).toBe('–');
    expect(automationClass('constructor')).toBe(automationClass('MANUAL'));
    expect(optionLabel('IN_PROGRESS')).toBe('In Progress');
    expect(optionLabel('API')).toBe('API');
  });

  it('describeDelete_withHistory_statesWhatIsLostAndKept', () => {
    const text = describeDelete(sumUsage([{ executions: 1, scripts: 0, defects: 1 }, { executions: 2, scripts: 1, defects: 0 }, undefined]));
    expect(text).toContain('deletes 3 execution results and 1 generated script');
    expect(text).toContain('1 linked defect will be kept but unlinked');
  });
});

describe('list parameters', () => {
  it('readFilter_unsupportedValues_areIgnored', () => {
    expect(readFilter(new URLSearchParams('priority=URGENT&testType=API&q=%20x%20&other=1'))).toEqual({ testType: 'API', q: 'x' });
  });

  it.each(['0', '-1', '1.5', 'abc', '1e99'])('readPage_invalid %s_isPageOne', (value) => {
    expect(readPage(new URLSearchParams({ page: value }))).toBe(1);
  });

  it('toQuery_pageAndSort_becomeOffsetAndOrder', () => {
    expect(toQuery(new URLSearchParams('page=3&sort=tcId-asc'))).toEqual({ sort: 'tcId', order: 'asc', limit: 50, offset: 100 });
  });

  it('withParam_changedFilter_returnsToFirstPage', () => {
    expect(withParam(new URLSearchParams('page=3&tag=a'), 'tag', '').toString()).toBe('');
  });
});
