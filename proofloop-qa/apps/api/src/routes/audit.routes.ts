import { Router } from 'express';
import { getAuditEntityTypes, getAuditLogs } from '../controllers/audit.controller';
import { authenticate, requireRole } from '../middlewares/auth.middleware';

/** Mounted at /api. Attach `authenticate` per route: router.use would guard every /api request. */
const router = Router();

const admins = requireRole(['ADMIN']);

// Read only, so ADMIN API tokens are welcome (export to a log system).
router.get('/organization/audit-logs', authenticate, admins, getAuditLogs);
router.get('/organization/audit-logs/entity-types', authenticate, admins, getAuditEntityTypes);

export default router;
