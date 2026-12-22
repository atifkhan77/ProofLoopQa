import type { Response } from 'express';
import type { AuthRequest } from '../middlewares/auth.middleware';
import * as apiTokens from '../services/access/api-token.service';
import { respondWithError } from '../services/access/reject';
import { createApiTokenSchema } from '../validations/api-token.validation';

export const createApiToken = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { token, apiToken } = await apiTokens.createApiToken(req.user!, createApiTokenSchema.parse(req.body));
    res.status(201).json({ ...apiToken, token });
  } catch (error) {
    respondWithError(error, res);
  }
};

export const listApiTokens = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    res.json(await apiTokens.listApiTokens(req.user!));
  } catch (error) {
    respondWithError(error, res);
  }
};

export const revokeApiToken = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    await apiTokens.revokeApiToken(req.user!, req.params.tokenId);
    res.status(204).send();
  } catch (error) {
    respondWithError(error, res);
  }
};
