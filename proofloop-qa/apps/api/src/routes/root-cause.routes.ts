import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  analyseDefect,
  analyseExecution,
  getDefectRootCause,
  getExecutionRootCause,
  getFailedRuns,
  getFailureClusters,
  getRunComparison,
} from '../controllers/root-cause.controller';
import { authenticate, requireRole } from '../middlewares/auth.middleware';
import { generationRateLimiter } from '../services/ai/generation-limiter';

/** Mounted at /api. Attach `authenticate` per route: router.use would guard every /api request. */
const router = Router();
const writers = requireRole(['ADMIN', 'QA_LEAD', 'QA_ENGINEER']);

/** Only AI calls cost money: the fixed rules must not use up the organization's generation budget. */
const limitAiCalls = (req: Request, res: Response, next: NextFunction) => {
  if ((req.body as { useAi?: unknown } | undefined)?.useAi === true) void generationRateLimiter(req, res, next);
  else next();
};

// GET: stored analysis. POST: analyse (again), with { useAi: true } refined by the configured model.
router.get('/defects/:defectId/root-cause', authenticate, getDefectRootCause);
router.post('/defects/:defectId/root-cause', authenticate, writers, limitAiCalls, analyseDefect);
router.get('/automation/executions/:executionId/root-cause', authenticate, getExecutionRootCause);
router.post('/automation/executions/:executionId/root-cause', authenticate, writers, limitAiCalls, analyseExecution);
router.get('/automation/executions/:executionId/root-cause/comparison', authenticate, getRunComparison);

// Older URLs of the two GET routes
router.get('/ai/root-cause/defect/:defectId', authenticate, getDefectRootCause);
router.get('/ai/root-cause/execution/:executionId', authenticate, getExecutionRootCause);

router.get('/projects/:projectId/root-cause/failed-runs', authenticate, getFailedRuns);
router.get('/projects/:projectId/root-cause/clusters', authenticate, getFailureClusters);

export default router;
