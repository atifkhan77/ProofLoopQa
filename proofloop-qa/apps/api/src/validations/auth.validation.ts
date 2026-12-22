import { z } from 'zod';
import { isPasswordSameAsEmail, passwordIssue } from '../services/access/password-policy';

const email = z.string().trim().toLowerCase().email('Invalid email address');

/** Policy for every NEW password. Login accepts any value so that older passwords keep working. */
export const newPasswordField = z.string().superRefine((password, ctx) => {
  const message = passwordIssue(password);
  if (message) ctx.addIssue({ code: z.ZodIssueCode.custom, message });
});

export const PASSWORD_IS_EMAIL = 'Password must be different from your email address';

export const registerSchema = z
  .object({
    email,
    password: newPasswordField,
    firstName: z.string().trim().min(1, 'First name is required'),
    lastName: z.string().trim().min(1, 'Last name is required'),
    organizationName: z.string().trim().min(1, 'Organization name is required'),
  })
  .refine((data) => !isPasswordSameAsEmail(data.password, data.email), { message: PASSWORD_IS_EMAIL, path: ['password'] });

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Password is required'),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email format'),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(1, 'Reset token is required'),
  newPassword: newPasswordField,
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: newPasswordField,
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: 'New password must be different from the current one',
    path: ['newPassword'],
  });

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
