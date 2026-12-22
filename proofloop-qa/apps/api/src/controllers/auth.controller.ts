import { Request, Response } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { hashToken } from '@proofloop/shared';
import { prisma } from '../db';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from '../validations/auth.validation';
import { AuthRequest } from '../middlewares/auth.middleware';
import { BCRYPT_ROUNDS, changePassword, publicUserSelect, resetPasswordWithToken, signOutEverywhere } from '../services/access/account.service';
import { respondWithError } from '../services/access/reject';
import { signSession } from '../services/access/session';
import { recordAudit } from '../services/audit.service';
import { handleError, isUniqueViolation } from '../utils/http-error';
import { hashPassword, verifyPassword } from '../utils/password';

// Compared against when the email is unknown, so login timing does not reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('proofloop-dummy-password', BCRYPT_ROUNDS);

export const register = async (req: Request, res: Response): Promise<void> => {
  try {
    const data = registerSchema.parse(req.body);
    const passwordHash = await hashPassword(data.password, BCRYPT_ROUNDS);

    // Create the organization and its first user (ADMIN) atomically.
    const user = await prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({ data: { name: data.organizationName } });
      const admin = await tx.user.create({
        data: {
          email: data.email,
          passwordHash,
          firstName: data.firstName,
          lastName: data.lastName,
          organizationId: org.id,
          role: 'ADMIN',
        },
        select: publicUserSelect,
      });
      await recordAudit(
        admin,
        { action: 'organization.created', entityType: 'Organization', entityId: org.id, details: { name: org.name } },
        tx,
      );
      return admin;
    });

    res.status(201).json({ user, token: signSession(user) });
  } catch (error) {
    // Unique constraint on email; also covers concurrent registrations racing past any pre-check.
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: 'Email already in use' });
      return;
    }
    handleError(error, res);
  }
};

export const login = async (req: Request, res: Response): Promise<void> => {
  try {
    const data = loginSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: data.email } });

    const isValidPassword = await verifyPassword(data.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !isValidPassword) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    // Checked AFTER the password: otherwise anyone could learn that an email belongs to a
    // deactivated account without knowing its password (cf. AUTH-03).
    if (user.deletedAt !== null) {
      res.status(403).json({ error: 'Account has been deactivated. Contact your administrator.' });
      return;
    }

    // Same public fields as register / me: never passwordHash, resetToken or resetTokenExpiry.
    const publicUser = Object.fromEntries(
      Object.keys(publicUserSelect).map((key) => [key, user[key as keyof typeof publicUserSelect]]),
    );
    res.json({ user: publicUser, token: signSession(user) });
  } catch (error) {
    handleError(error, res);
  }
};

export const me = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: publicUserSelect,
    });

    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    res.json({ user });
  } catch (error) {
    handleError(error, res);
  }
};

export const forgotPassword = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email } = forgotPasswordSchema.parse(req.body);

    const user = await prisma.user.findUnique({ where: { email } });

    if (!user || user.deletedAt !== null) {
      // Security: Always return 200 OK even if the email doesn't exist to prevent email enumeration attacks
      res.status(200).json({ message: 'If an account exists, a reset link has been sent.' });
      return;
    }

    // Generate a secure 64-character hex token
    const resetToken = crypto.randomBytes(32).toString('hex');
    const resetTokenExpiry = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes from now

    // Only the SHA-256 of the token is stored: a database read alone cannot reset a password.
    await prisma.user.update({
      where: { id: user.id },
      data: { resetToken: hashToken(resetToken), resetTokenExpiry },
    });

    // In Production: Send this link via Email (e.g., Nodemailer/SendGrid)
    const resetLink = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/reset-password?token=${resetToken}`;
    // No mail service yet: the link is logged only outside production (logs must not hold live tokens).
    if (process.env.NODE_ENV !== 'production') {
      console.log(`\n🔒 [DEV ONLY] Password Reset Link for ${email}: \n${resetLink}\n`);
    }

    res.status(200).json({ message: 'If an account exists, a reset link has been sent.' });
  } catch (error) {
    handleError(error, res);
  }
};

export const resetPassword = async (req: Request, res: Response): Promise<void> => {
  try {
    const { token, newPassword } = resetPasswordSchema.parse(req.body);
    await resetPasswordWithToken(token, newPassword);
    res.status(200).json({ message: 'Password has been successfully reset' });
  } catch (error) {
    respondWithError(error, res);
  }
};

/** Signs out all other sessions; the response carries a new session for this one. */
export const changeOwnPassword = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    const user = await changePassword(req.user!.id, currentPassword, newPassword);
    res.json({ user, token: signSession(user) });
  } catch (error) {
    respondWithError(error, res);
  }
};

export const logoutEverywhere = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    await signOutEverywhere(req.user!.id);
    res.status(204).send();
  } catch (error) {
    respondWithError(error, res);
  }
};
