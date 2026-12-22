import { Router } from 'express';
import * as defects from '../controllers/defect.controller';
import { authenticate, requireRole } from '../middlewares/auth.middleware';

/**
 * Mounted at /api. `authenticate` is attached PER ROUTE (not router.use) so this router does
 * not intercept unrelated /api requests such as /api/health (ISSUE-LOG P1).
 */
const router = Router();

const writers = requireRole(['ADMIN', 'QA_LEAD', 'QA_ENGINEER']);
const deleters = requireRole(['ADMIN', 'QA_LEAD']);

// List, create and analyse the defects of a project
router.get('/projects/:projectId/defects', authenticate, defects.getProjectDefects);
router.post('/projects/:projectId/defects', authenticate, writers, defects.createDefect);
router.get('/projects/:projectId/defects/export', authenticate, defects.exportDefects);
router.get('/projects/:projectId/defects/trends', authenticate, defects.getDefectTrends);
// POST: the draft text can exceed URL limits and does not belong in access logs. Changes nothing.
router.post('/projects/:projectId/defects/similar', authenticate, writers, defects.getSimilarDefects);

// A single defect
router.get('/defects/:defectId', authenticate, defects.getDefectById);
router.patch('/defects/:defectId', authenticate, writers, defects.updateDefect);
router.delete('/defects/:defectId', authenticate, deleters, defects.deleteDefect);
router.get('/defects/:defectId/history', authenticate, defects.getHistory);

// Discussion. Author / ADMIN rules are checked in the service.
router.get('/defects/:defectId/comments', authenticate, defects.getComments);
router.post('/defects/:defectId/comments', authenticate, writers, defects.createComment);
router.patch('/defects/:defectId/comments/:commentId', authenticate, writers, defects.updateComment);
router.delete('/defects/:defectId/comments/:commentId', authenticate, writers, defects.deleteComment);

export default router;
