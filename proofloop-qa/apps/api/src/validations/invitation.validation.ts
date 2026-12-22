import { z } from 'zod';
import { firstNameField, lastNameField, newPasswordField } from './auth.validation';
import { roleField } from './organization.validation';

const token = z.string().min(1, 'Invitation token is required').max(200, 'Invalid invitation token');

export const createInvitationSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address'),
  role: roleField,
});

export const inspectInvitationSchema = z.object({ token });

export const acceptInvitationSchema = z.object({
  token,
  firstName: firstNameField,
  lastName: lastNameField,
  password: newPasswordField,
});
