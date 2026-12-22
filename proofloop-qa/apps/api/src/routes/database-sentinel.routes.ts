import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  buildDatabaseCheck,
  createDatabaseCheck,
  deleteDatabaseCheck,
  executeDatabaseSentinelQuery,
  getDatabaseCheckRuns,
  getDatabaseChecks,
  getDatabaseConnection,
  getDatabaseSchema,
  runAllDatabaseChecks,
  runDatabaseCheck,
  testDatabaseConnection,
  updateDatabaseCheck,
  updateDatabaseConnection,
} from '../controllers/database-sentinel.controller';
import { RedisFallbackStore } from '../lib/rate-limit-store';
import { authenticate, requireRole, type AuthRequest } from '../middlewares/auth.middleware';

const router = Router();
const writers = requireRole(['ADMIN', 'QA_LEAD', 'QA_ENGINEER']);
// Connection strings carry database credentials: leads and admins only.
const connectionManagers = requireRole(['ADMIN', 'QA_LEAD']);

const DEFAULT_LIMIT = 30;
const configured = Number(process.env.DATABASE_SENTINEL_RATE_LIMIT);

/**
 * Everything that connects to a target database counts, per organization and minute. Runs after
 * `authenticate` and the role check, so req.user is set and refused requests are not counted.
 */
const targetLimiter = rateLimit({
  store: new RedisFallbackStore('database-sentinel'),
  windowMs: 60 * 1000,
  limit: Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_LIMIT,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `org:${(req as AuthRequest).user!.organizationId}`,
  handler: (_req, res) => {
    res.status(429).json({ error: 'Too many database requests for your organization. Try again in a minute.' });
  },
});

const database = '/environments/:environmentId/database';

router.get(`${database}/connection`, authenticate, getDatabaseConnection);
router.put(`${database}/connection`, authenticate, connectionManagers, updateDatabaseConnection);
router.post(`${database}/connection/test`, authenticate, connectionManagers, targetLimiter, testDatabaseConnection);

router.post(`${database}/query`, authenticate, writers, targetLimiter, executeDatabaseSentinelQuery);
router.post('/database/query', authenticate, writers, targetLimiter, executeDatabaseSentinelQuery);

router.get(`${database}/schema`, authenticate, writers, targetLimiter, getDatabaseSchema);

router.get(`${database}/checks`, authenticate, getDatabaseChecks);
router.post(`${database}/checks`, authenticate, writers, createDatabaseCheck);
router.post(`${database}/checks/build`, authenticate, writers, targetLimiter, buildDatabaseCheck);
router.post(`${database}/checks/run`, authenticate, writers, targetLimiter, runAllDatabaseChecks);

router.patch('/database/checks/:checkId', authenticate, writers, updateDatabaseCheck);
router.delete('/database/checks/:checkId', authenticate, writers, deleteDatabaseCheck);
router.post('/database/checks/:checkId/run', authenticate, writers, targetLimiter, runDatabaseCheck);
router.get('/database/checks/:checkId/runs', authenticate, getDatabaseCheckRuns);

export default router;
