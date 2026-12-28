import { Router } from 'express';
import { createApiToken, listApiTokens, revokeApiToken } from '../controllers/api-token.controller';
import { authenticate, requireRole, requireSession } from '../middlewares/auth.middleware';

/** Mounted at /api. Attach `authenticate` per route: router.use would guard every /api request. */
const router = Router();

const writers = requireRole(['ADMIN', 'QA_LEAD', 'QA_ENGINEER']);

// Listing and revoking stay open to VIEWER: a demoted member must be able to revoke their own tokens.
router.get('/organization/api-tokens', authenticate, requireSession, listApiTokens);
router.post('/organization/api-tokens', authenticate, requireSession, writers, createApiToken);
router.delete('/organization/api-tokens/:tokenId', authenticate, requireSession, revokeApiToken);

export default router;
