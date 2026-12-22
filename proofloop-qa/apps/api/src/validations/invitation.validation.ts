import { z } from 'zod';
import { newPasswordField } from './auth.validation';
import { roleField } from './organization.validation';

const token = z.string().min(1, 'Invitation token is required').max(200, 'Invalid invitation token');

export const createInvitationSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address'),
  role: roleField,
});

export const inspectInvitationSchema = z.object({ token });

export const acceptInvitationSchema = z.object({
  token,
  firstName: z.string().trim().min(1, 'First name is required').max(100, 'First name is too long'),
  lastName: z.string().trim().min(1, 'Last name is required').max(100, 'Last name is too long'),
  password: newPasswordField,
});
