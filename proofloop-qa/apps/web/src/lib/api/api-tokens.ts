import type { UserRole } from './organization';
import { api } from '../api-client';

export interface ApiToken {
  id: string;
  name: string;
  prefix: string;
  role: UserRole;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  user: { id: string; firstName: string; lastName: string; email: string };
}

export const getApiTokens = async (): Promise<ApiToken[]> => {
  const res = await api.get<ApiToken[]>('/organization/api-tokens');
  return res.data;
};

/** `token` is returned only here and cannot be retrieved later. */
export const createApiToken = async (data: {
  name: string;
  role: UserRole;
  expiresInDays: number | null;
}): Promise<ApiToken & { token: string }> => {
  const res = await api.post<ApiToken & { token: string }>('/organization/api-tokens', data);
  return res.data;
};

export const revokeApiToken = async (tokenId: string): Promise<void> => {
  await api.delete(`/organization/api-tokens/${encodeURIComponent(tokenId)}`);
};
