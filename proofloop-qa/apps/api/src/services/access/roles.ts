import type { Role } from '@proofloop/prisma';

const RANK: Record<Role, number> = { VIEWER: 0, QA_ENGINEER: 1, QA_LEAD: 2, ADMIN: 3 };

/** The less privileged of two roles. */
export const lowerRole = (a: Role, b: Role): Role => (RANK[a] <= RANK[b] ? a : b);

export const isRoleAbove = (role: Role, limit: Role): boolean => RANK[role] > RANK[limit];
