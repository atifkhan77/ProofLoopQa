import { Router } from 'express';
import {
  addEnvironmentVariable,
  deleteEnvironment,
  deleteEnvironmentVariable,
  getEnvironmentVariables,
  updateEnvironment,
  updateEnvironmentVariable,
} from '../controllers/environment.controller';
import { authenticate, requireRole } from '../middlewares/auth.middleware';

/**
 * Mounted at /api -> /api/environments/:environmentId and .../variables.
 * (Not in environment.routes.ts: that router is mounted at /api/projects, which would give
 * /api/projects/:environmentId/variables – an environment id in a project URL, cf. ROUTE-02.)
 * `authenticate` per route so this router never intercepts other /api requests (P1).
 */
const router = Router();

// Read: all authenticated roles; secret values are always masked.
router.get('/environments/:environmentId/variables', authenticate, getEnvironmentVariables);

// Write: QA_ENGINEER and above.
const writers = requireRole(['ADMIN', 'QA_LEAD', 'QA_ENGINEER']);
router.post('/environments/:environmentId/variables', authenticate, writers, addEnvironmentVariable);
router.patch('/environments/:environmentId/variables/:variableId', authenticate, writers, updateEnvironmentVariable);
router.delete('/environments/:environmentId/variables/:variableId', authenticate, writers, deleteEnvironmentVariable);

router.patch('/environments/:environmentId', authenticate, writers, updateEnvironment);
// Deleting an environment removes every variable in it.
router.delete('/environments/:environmentId', authenticate, requireRole(['ADMIN', 'QA_LEAD']), deleteEnvironment);

export default router;
