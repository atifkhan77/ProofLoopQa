import type { User } from '@/contexts/auth-context';
import { api } from '../api-client';

export interface ForgotPasswordRequest {
  email: string;
}

export interface ResetPasswordRequest {
  token: string;
  newPassword: string;
}

export interface AuthMessageResponse {
  message: string;
}

export const requestPasswordReset = async (email: string): Promise<AuthMessageResponse> => {
  const res = await api.post<AuthMessageResponse>('/auth/forgot-password', { email });
  return res.data;
};

export const submitPasswordReset = async (data: ResetPasswordRequest): Promise<AuthMessageResponse> => {
  const res = await api.post<AuthMessageResponse>('/auth/reset-password', data);
  return res.data;
};

export interface SessionResponse {
  token: string;
  user: User;
}

/** Ends all other sessions; the response carries a new one for this browser. */
export const changePassword = async (data: { currentPassword: string; newPassword: string }): Promise<SessionResponse> => {
  const res = await api.post<SessionResponse>('/auth/change-password', data);
  return res.data;
};

export const signOutEverywhere = async (): Promise<void> => {
  await api.post('/auth/logout-all');
};
