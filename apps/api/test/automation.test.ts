import { describe, expect, it } from 'vitest';
import { reviewScriptChange } from '../src/services/automation/script-review';
import { createAutomationProjectSchema, listRunsQuerySchema, updateAutomationProjectSchema } from '../src/validations/automation.validation';

const approved = { code: 'a', fileName: 'a.spec.ts', status: 'APPROVED' };
const draft = { ...approved, status: 'DRAFT' };

describe('reviewScriptChange', () => {
  it.each([
    ['approvedCodeEdited_returnsToDraft', approved, { code: 'b' }, 'DRAFT', 'script.approval_revoked'],
    ['approvedFileRenamed_returnsToDraft', approved, { fileName: 'b.spec.ts' }, 'DRAFT', 'script.approval_revoked'],
    ['approvedSavedUnchanged_staysApproved', approved, { code: 'a' }, 'APPROVED', null],
    ['editedAndApprovedTogether_isApprovedAgain', approved, { code: 'b', status: 'APPROVED' }, 'APPROVED', 'script.approved'],
    ['draftApproved_isApproved', draft, { status: 'APPROVED' }, 'APPROVED', 'script.approved'],
    ['approvedWithdrawn_isDraft', approved, { status: 'DRAFT' }, 'DRAFT', 'script.approval_revoked'],
    ['draftEdited_staysDraft', draft, { code: 'b' }, 'DRAFT', 'script.updated'],
  ] as const)('reviewScriptChange_%s', (_name, current, change, status, action) => {
    expect(reviewScriptChange(current, change)).toMatchObject({ status, action });
  });
});

describe('automation validation', () => {
  it.each([
    ['https://github.com/acme/shop', true],
    ['', true],
    ['https://user:test-fake-token@github.com/acme/shop', false],
    ['https://test-fake-token@github.com/acme/shop', false],
    ['javascript:alert(1)', false],
  ])('repository_%s_validIs%s', (repository, valid) => {
    expect(createAutomationProjectSchema.safeParse({ name: 'x', repository }).success).toBe(valid);
  });

  it.each([['main', true], ['feature/a-1', true], ['', true], ['--upload-pack=x', false], ['a..b', false], ['a b', false]])('branch_%s_validIs%s', (branch, valid) => {
    expect(createAutomationProjectSchema.safeParse({ name: 'x', branch }).success).toBe(valid);
  });

  it('updateAutomationProjectSchema_emptyBody_isRejected', () => {
    expect(updateAutomationProjectSchema.safeParse({}).success).toBe(false);
  });

  it('listRunsQuerySchema_statusList_isSplitAndChecked', () => {
    expect(listRunsQuerySchema.parse({ status: 'PASSED,FAILED', limit: '10' })).toEqual({ status: ['PASSED', 'FAILED'], limit: 10, offset: 0 });
    expect(listRunsQuerySchema.safeParse({ status: 'PASSED,BOGUS' }).success).toBe(false);
    expect(listRunsQuerySchema.parse({})).toEqual({ limit: 50, offset: 0 });
  });
});
