import type { SessionResponse } from './auth';
import type { UserRole } from './organization';
import { api } from '../api-client';

export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';

export interface Invitation {
  id: string;
  email: string;
  role: UserRole;
  status: InvitationStatus;
  expiresAt: string;
  createdAt: string;
  invitedBy: { id: string; firstName: string; lastName: string } | null;
}

/** What an invitee sees before accepting. */
export interface InvitationPreview {
  email: string;
  role: UserRole;
  organizationName: string;
  expiresAt: string;
}

export const getInvitations = async (): Promise<Invitation[]> => {
  const res = await api.get<Invitation[]>('/organization/invitations');
  return res.data;
};

/** `inviteUrl` is returned only here and cannot be retrieved later. */
export const createInvitation = async (data: { email: string; role: UserRole }): Promise<Invitation & { inviteUrl: string }> => {
  const res = await api.post<Invitation & { inviteUrl: string }>('/organization/invitations', data);
  return res.data;
};

export const revokeInvitation = async (invitationId: string): Promise<void> => {
  await api.delete(`/organization/invitations/${encodeURIComponent(invitationId)}`);
};

export const inspectInvitation = async (token: string): Promise<InvitationPreview> => {
  const res = await api.post<InvitationPreview>('/invitations/inspect', { token });
  return res.data;
};

export const acceptInvitation = async (data: {
  token: string;
  firstName: string;
  lastName: string;
  password: string;
}): Promise<SessionResponse> => {
  const res = await api.post<SessionResponse>('/invitations/accept', data);
  return res.data;
};
