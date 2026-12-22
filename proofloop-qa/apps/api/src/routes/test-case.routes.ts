import express, { Router } from 'express';
import * as controller from '../controllers/test-case.controller';
import { authenticate, requireRole } from '../middlewares/auth.middleware';

/**
 * Mounted at /api. `authenticate` is attached PER ROUTE (not router.use) so this
 * router does not intercept unrelated /api requests such as /api/health.
 */
const router = Router();
const writers = [authenticate, requireRole(['ADMIN', 'QA_LEAD', 'QA_ENGINEER'])];

// Project level: list (filters, sorting, paging), tags in use, design hints
router.get('/projects/:projectId/test-cases', authenticate, controller.getProjectTestCases);
router.get('/projects/:projectId/test-cases/tags', authenticate, controller.getProjectTags);
router.get('/projects/:projectId/test-cases/lint', authenticate, controller.lintProjectTestCases);

// Create a test case (with optional steps) inside a project
router.post('/projects/:projectId/test-cases', writers, controller.createTestCase);

// Priority, automation status, tags or delete for up to 200 test cases, all or nothing
router.post('/projects/:projectId/test-cases/bulk', writers, controller.bulkChangeTestCases);

// CSV. The body is read only after the role check; ?dryRun=false commits, anything else previews
router.get('/projects/:projectId/test-cases/export', authenticate, controller.exportTestCases);
router.post(
  '/projects/:projectId/test-cases/import',
  writers,
  express.text({ type: 'text/csv', limit: '1mb' }),
  controller.importTestCases,
);

// Single test case
router.get('/test-cases/:testCaseId', authenticate, controller.getTestCaseById);
router.get('/test-cases/:testCaseId/history', authenticate, controller.getTestCaseHistory);
router.get('/test-cases/:testCaseId/lint', authenticate, controller.lintTestCase);
router.patch('/test-cases/:testCaseId', writers, controller.updateTestCase);
router.delete('/test-cases/:testCaseId', writers, controller.deleteTestCase);
router.post('/test-cases/:testCaseId/duplicate', writers, controller.duplicateTestCase);

export default router;
