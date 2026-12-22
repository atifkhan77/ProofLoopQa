import type { Role } from '@proofloop/prisma';

export const REQUIREMENT_STATUSES = ['DRAFT', 'IN_REVIEW', 'APPROVED'] as const;
export type RequirementStatus = (typeof REQUIREMENT_STATUSES)[number];

const TRANSITIONS: Record<RequirementStatus, readonly RequirementStatus[]> = {
  DRAFT: ['IN_REVIEW'],
  IN_REVIEW: ['APPROVED', 'DRAFT'],
  APPROVED: ['DRAFT'],
};

const APPROVERS: readonly Role[] = ['ADMIN', 'QA_LEAD'];

export type TransitionResult = { allowed: true } | { allowed: false; httpStatus: 403 | 409; reason: string };

/** Whether `role` may move a requirement from `from` to `to`. Write access itself is checked by the route. */
export function checkTransition(from: string, to: RequirementStatus, role: Role): TransitionResult {
  const targets = TRANSITIONS[from as RequirementStatus] ?? [];
  if (!targets.includes(to)) {
    return { allowed: false, httpStatus: 409, reason: `Cannot change status from ${from} to ${to}` };
  }
  if (to === 'APPROVED' && !APPROVERS.includes(role)) {
    return { allowed: false, httpStatus: 403, reason: 'Only an Admin or QA Lead can approve a requirement' };
  }
  return { allowed: true };
}

/** An approval covers the text that was reviewed: changing that text returns the requirement to DRAFT. */
export function statusAfterEdit(current: string, contentChanged: boolean): string {
  return current === 'APPROVED' && contentChanged ? 'DRAFT' : current;
}
