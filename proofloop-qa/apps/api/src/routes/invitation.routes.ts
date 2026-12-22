import { Router } from 'express';
import {
  acceptInvitation,
  createInvitation,
  inspectInvitation,
  listInvitations,
  revokeInvitation,
} from '../controllers/invitation.controller';
import { authenticate, requireRole, requireSession } from '../middlewares/auth.middleware';
import { invitationRateLimiter } from '../middlewares/rate-limiter';

/** Mounted at /api. Attach `authenticate` per route: router.use would guard every /api request. */
const router = Router();

const admins = requireRole(['ADMIN']);

router.get('/organization/invitations', authenticate, requireSession, admins, listInvitations);
router.post('/organization/invitations', authenticate, requireSession, admins, createInvitation);
router.delete('/organization/invitations/:invitationId', authenticate, requireSession, admins, revokeInvitation);

// Public. POST also for the lookup: tokens in a request URL would end up in access logs.
router.post('/invitations/inspect', invitationRateLimiter, inspectInvitation);
router.post('/invitations/accept', invitationRateLimiter, acceptInvitation);

export default router;
