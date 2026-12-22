import type { Prisma } from '@proofloop/prisma';
import { hashToken } from '@proofloop/shared';
import { prisma } from '../../db';
import { hashPassword, verifyPassword } from '../../utils/password';
import { PASSWORD_IS_EMAIL } from '../../validations/auth.validation';
import { recordAudit } from '../audit.service';
import { isPasswordSameAsEmail } from './password-policy';
import { Reject, rejectField } from './reject';

export const BCRYPT_ROUNDS = 12;

export const publicUserSelect = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
  organizationId: true,
} as const;

/** Ends every session issued so far (SEC-14) and cancels a pending reset link. */
const endSessions = () => ({ passwordChangedAt: new Date(), resetToken: null, resetTokenExpiry: null });

const userAudit = (action: string, userId: string) => ({ action, entityType: 'User', entityId: userId });

/** Applies `data` if `where` still matches; false means that a concurrent request was faster. */
async function updateUserOnce(where: Prisma.UserWhereInput & { id: string }, data: Prisma.UserUpdateManyMutationInput, action: string) {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.user.updateMany({ where, data });
    if (count === 0) return null;
    const user = await tx.user.findUniqueOrThrow({ where: { id: where.id }, select: publicUserSelect });
    await recordAudit(user, userAudit(action, user.id), tx);
    return user;
  });
}

export async function resetPasswordWithToken(token: string, newPassword: string): Promise<void> {
  const invalid = new Reject(400, 'Invalid or expired password reset token');
  const resetToken = hashToken(token);
  const user = await prisma.user.findUnique({ where: { resetToken } });
  if (!user || user.deletedAt || !user.resetTokenExpiry || user.resetTokenExpiry < new Date()) throw invalid;
  if (isPasswordSameAsEmail(newPassword, user.email)) throw rejectField('newPassword', PASSWORD_IS_EMAIL);

  const passwordHash = await hashPassword(newPassword, BCRYPT_ROUNDS);
  const updated = await updateUserOnce(
    { id: user.id, resetToken, deletedAt: null }, // the token is single use, also for parallel requests
    { passwordHash, ...endSessions() },
    'user.password_reset',
  );
  if (!updated) throw invalid;
}

/** Changes the password and ends all other sessions. The caller needs a new session afterwards. */
export async function changePassword(userId: string, currentPassword: string, newPassword: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await verifyPassword(currentPassword, user.passwordHash))) {
    // 400, not 401: the web client treats a 401 as "session expired" and would log the user out.
    throw rejectField('currentPassword', 'Current password is incorrect');
  }
  if (isPasswordSameAsEmail(newPassword, user.email)) throw rejectField('newPassword', PASSWORD_IS_EMAIL);

  const passwordHash = await hashPassword(newPassword, BCRYPT_ROUNDS);
  const updated = await updateUserOnce(
    { id: userId, passwordHash: user.passwordHash, deletedAt: null },
    { passwordHash, ...endSessions() },
    'user.password_changed',
  );
  if (!updated) throw new Reject(409, 'Your account was changed at the same time. Please try again.');
  return updated;
}

export async function signOutEverywhere(userId: string): Promise<void> {
  await updateUserOnce({ id: userId }, endSessions(), 'user.signed_out_everywhere');
}
