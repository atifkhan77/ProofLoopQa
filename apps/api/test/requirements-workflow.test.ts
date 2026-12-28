import { describe, expect, it } from 'vitest';
import { checkTransition, statusAfterEdit, type RequirementStatus } from '../src/services/requirements/status-workflow';
import { planCriteriaSync } from '../src/services/requirements/criteria-sync';

type Role = Parameters<typeof checkTransition>[2];

describe('checkTransition', () => {
  it.each<[string, RequirementStatus, Role]>([
    ['DRAFT', 'IN_REVIEW', 'QA_ENGINEER'],
    ['IN_REVIEW', 'DRAFT', 'QA_ENGINEER'],
    ['IN_REVIEW', 'APPROVED', 'QA_LEAD'],
    ['IN_REVIEW', 'APPROVED', 'ADMIN'],
    ['APPROVED', 'DRAFT', 'QA_ENGINEER'],
  ])('checkTransition_%s_to_%s_as_%s_isAllowed', (from, to, role) => {
    expect(checkTransition(from, to, role)).toEqual({ allowed: true });
  });

  it.each<[string, RequirementStatus]>([
    ['DRAFT', 'APPROVED'],
    ['DRAFT', 'DRAFT'],
    ['APPROVED', 'IN_REVIEW'],
    ['APPROVED', 'APPROVED'],
    ['UNKNOWN', 'DRAFT'],
  ])('checkTransition_%s_to_%s_isConflictEvenForAdmin', (from, to) => {
    expect(checkTransition(from, to, 'ADMIN')).toMatchObject({ allowed: false, httpStatus: 409 });
  });

  it('checkTransition_approveAsEngineer_isForbidden', () => {
    expect(checkTransition('IN_REVIEW', 'APPROVED', 'QA_ENGINEER')).toMatchObject({ allowed: false, httpStatus: 403 });
  });
});

describe('statusAfterEdit', () => {
  it.each([
    ['APPROVED', true, 'DRAFT'],
    ['APPROVED', false, 'APPROVED'],
    ['IN_REVIEW', true, 'IN_REVIEW'],
    ['DRAFT', true, 'DRAFT'],
  ])('statusAfterEdit_%s_contentChanged_%s_becomes_%s', (current, changed, expected) => {
    expect(statusAfterEdit(current, changed)).toBe(expected);
  });
});

describe('planCriteriaSync', () => {
  const current = [
    { id: 'a', description: 'A' },
    { id: 'b', description: 'B' },
  ];

  it('planCriteriaSync_sameList_needsNoSteps', () => {
    expect(planCriteriaSync(current, current)).toEqual({ removeIds: [], edits: [], additions: [], unknownIds: [] });
  });

  it('planCriteriaSync_mixedChanges_splitsIntoSteps', () => {
    const plan = planCriteriaSync(current, [{ id: 'b', description: 'B2' }, { description: 'C' }]);
    expect(plan).toEqual({ removeIds: ['a'], edits: [{ id: 'b', description: 'B2' }], additions: ['C'], unknownIds: [] });
  });

  it('planCriteriaSync_foreignId_isReportedAndNotEdited', () => {
    const plan = planCriteriaSync(current, [...current, { id: 'x', description: 'X' }]);
    expect(plan).toMatchObject({ unknownIds: ['x'], edits: [] });
  });
});
