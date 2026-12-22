import { Router } from 'express';
import {
  cancelExecution,
  createAutomationProject,
  deleteAutomationProject,
  getAutomationProjects,
  getAutomationExecutions,
  getAutomationExecution,
  triggerExecution,
  updateAutomationProject,
} from '../controllers/automation.controller';
import { getScripts, generateScript, updateScript, deleteScript, downloadScript } from '../controllers/script.controller';
import { authenticate, requireRole } from '../middlewares/auth.middleware';
import { generationRateLimiter } from '../services/ai/generation-limiter';

/**
 * Mounted at /api. `authenticate` is attached PER ROUTE (not router.use) so this
 * router does not intercept unrelated /api requests such as /api/health.
 */
const router = Router();

const writers = requireRole(['ADMIN', 'QA_LEAD', 'QA_ENGINEER']);
/** Deleting an automation project removes its runs and scripts as well. */
const leads = requireRole(['ADMIN', 'QA_LEAD']);

// Automation projects
router.get('/projects/:projectId/automation', authenticate, getAutomationProjects);
router.post('/projects/:projectId/automation', authenticate, writers, createAutomationProject);
router.patch('/automation/:automationProjectId', authenticate, writers, updateAutomationProject);
router.delete('/automation/:automationProjectId', authenticate, leads, deleteAutomationProject);

// List test runs and trigger a new test run
router.get('/automation/:automationProjectId/executions', authenticate, getAutomationExecutions);
router.post('/automation/:automationProjectId/executions', authenticate, writers, triggerExecution);

// One run with logs and per-test results
router.get('/automation/executions/:executionId', authenticate, getAutomationExecution);
router.post('/automation/executions/:executionId/cancel', authenticate, writers, cancelExecution);

// Generated Playwright scripts (stored in the DB; only APPROVED ones are executed)
router.get('/automation/:automationProjectId/scripts', authenticate, getScripts);
router.post('/automation/:automationProjectId/scripts/generate', authenticate, writers, generationRateLimiter, generateScript);
router.patch('/automation/scripts/:scriptId', authenticate, writers, updateScript);
router.delete('/automation/scripts/:scriptId', authenticate, writers, deleteScript);
router.get('/automation/scripts/:scriptId/download', authenticate, downloadScript);

export default router;
