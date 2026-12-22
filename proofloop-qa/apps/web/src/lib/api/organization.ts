import { api } from '../api-client';

export type UserRole = 'ADMIN' | 'QA_LEAD' | 'QA_ENGINEER' | 'VIEWER';

export interface OrgUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  createdAt: string;
  /** Present only when deactivated members were requested. */
  deletedAt?: string | null;
}

export const getOrganizationUsers = async (includeDeactivated = false): Promise<OrgUser[]> => {
  const res = await api.get<OrgUser[]>('/organization/users', { params: includeDeactivated ? { includeDeactivated } : {} });
  return res.data;
};

export const updateUserRole = async (userId: string, role: UserRole): Promise<OrgUser> => {
  const res = await api.patch<OrgUser>(`/organization/users/${encodeURIComponent(userId)}/role`, { role });
  return res.data;
};

export const softDeleteUser = async (userId: string): Promise<void> => {
  await api.delete(`/organization/users/${encodeURIComponent(userId)}`);
};

export const reactivateUser = async (userId: string): Promise<OrgUser> => {
  const res = await api.post<OrgUser>(`/organization/users/${encodeURIComponent(userId)}/reactivate`);
  return res.data;
};
