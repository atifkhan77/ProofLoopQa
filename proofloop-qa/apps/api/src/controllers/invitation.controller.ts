import type { Request, Response } from 'express';
import type { AuthRequest } from '../middlewares/auth.middleware';
import * as invitations from '../services/access/invitation.service';
import { respondWithError } from '../services/access/reject';
import { signSession } from '../services/access/session';
import { acceptInvitationSchema, createInvitationSchema, inspectInvitationSchema } from '../validations/invitation.validation';

export const createInvitation = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { email, role } = createInvitationSchema.parse(req.body);
    const { token, invitation } = await invitations.createInvitation(req.user!, email, role);
    const inviteUrl = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/accept-invite?token=${token}`;
    res.status(201).json({ ...invitation, inviteUrl });
  } catch (error) {
    respondWithError(error, res);
  }
};

export const listInvitations = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    res.json(await invitations.listInvitations(req.user!.organizationId));
  } catch (error) {
    respondWithError(error, res);
  }
};

export const revokeInvitation = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    await invitations.revokeInvitation(req.user!, req.params.invitationId);
    res.status(204).send();
  } catch (error) {
    respondWithError(error, res);
  }
};

export const inspectInvitation = async (req: Request, res: Response): Promise<void> => {
  try {
    const { token } = inspectInvitationSchema.parse(req.body);
    res.json(await invitations.inspectInvitation(token));
  } catch (error) {
    respondWithError(error, res);
  }
};

export const acceptInvitation = async (req: Request, res: Response): Promise<void> => {
  try {
    const user = await invitations.acceptInvitation(acceptInvitationSchema.parse(req.body));
    res.status(201).json({ user, token: signSession(user) });
  } catch (error) {
    respondWithError(error, res);
  }
};
