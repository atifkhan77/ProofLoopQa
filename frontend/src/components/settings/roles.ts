import type { UserRole } from '@/lib/api/organization';

/** Most to least privileged. */
export const ROLES: UserRole[] = ['ADMIN', 'QA_LEAD', 'QA_ENGINEER', 'VIEWER'];

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: 'Administrator',
  QA_LEAD: 'QA Lead',
  QA_ENGINEER: 'QA Engineer',
  VIEWER: 'Viewer (Read-only)',
};

/** `role` and everything below it; empty for an unknown role. */
export const rolesUpTo = (role: string | undefined): UserRole[] => {
  const index = ROLES.findIndex((candidate) => candidate === role);
  return index === -1 ? [] : ROLES.slice(index);
};
