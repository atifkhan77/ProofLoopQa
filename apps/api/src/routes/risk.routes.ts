import { Router } from 'express';
import {
  createRisk,
  deleteRisk,
  exportProjectRisks,
  getProjectRiskExposure,
  getProjectRisks,
  getProjectRiskSummary,
  getRiskById,
  getRiskHistoryById,
  updateRisk,
} from '../controllers/risk.controller';
import { authenticate, requireRole } from '../middlewares/auth.middleware';

/**
 * Mounted at /api. `authenticate` is attached PER ROUTE, not via router.use():
 * a router-level guard on an /api mount would intercept every unmatched /api
 * request (e.g. /api/health, unknown paths) and answer 401.
 */
const router = Router();
const writers = requireRole(['ADMIN', 'QA_LEAD', 'QA_ENGINEER']);

// Project-wide register and analysis (read-only, all authenticated roles)
router.get('/projects/:projectId/risks', authenticate, getProjectRisks);
router.get('/projects/:projectId/risks/export', authenticate, exportProjectRisks);
router.get('/projects/:projectId/risks/summary', authenticate, getProjectRiskSummary);
router.get('/projects/:projectId/risks/exposure', authenticate, getProjectRiskExposure);

// Create a risk under a specific requirement
router.post('/requirements/:requirementId/risks', authenticate, writers, createRisk);

router.get('/risks/:riskId', authenticate, getRiskById);
router.get('/risks/:riskId/history', authenticate, getRiskHistoryById);
router.patch('/risks/:riskId', authenticate, writers, updateRisk);
router.delete('/risks/:riskId', authenticate, writers, deleteRisk);

export default router;
