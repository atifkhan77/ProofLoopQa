import { Response } from 'express';
import { AuthRequest } from '../middlewares/auth.middleware';
import * as members from '../services/access/member.service';
import { respondWithError } from '../services/access/reject';
import { listUsersQuerySchema, updateUserRoleSchema } from '../validations/organization.validation';

export const getOrganizationUsers = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { includeDeactivated } = listUsersQuerySchema.parse(req.query);
    res.json(await members.listMembers(req.user!.organizationId, includeDeactivated));
  } catch (error) {
    respondWithError(error, res);
  }
};

export const updateUserRole = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { role } = updateUserRoleSchema.parse(req.body);
    res.json(await members.changeRole(req.user!, req.params.userId, role));
  } catch (error) {
    respondWithError(error, res);
  }
};

export const softDeleteUser = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { userId } = req.params;

    // Safeguard: no self-deactivation (would lock the caller out mid-session).
    if (userId === req.user!.id) {
      res.status(400).json({ error: 'You cannot deactivate your own account' });
      return;
    }

    await members.deactivateMember(req.user!, userId);
    res.status(204).send();
  } catch (error) {
    respondWithError(error, res);
  }
};

export const reactivateUser = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    res.json(await members.reactivateMember(req.user!, req.params.userId));
  } catch (error) {
    respondWithError(error, res);
  }
};
