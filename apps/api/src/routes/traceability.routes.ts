import { Router } from 'express';
import {
  addAcceptanceCriterion,
  getAcceptanceCriteria,
  getQuality,
  getQualityForProject,
  getRequirement,
  patchAcceptanceCriterion,
  patchRequirement,
  patchRequirementStatus,
  removeAcceptanceCriterion,
  removeRequirement,
} from '../controllers/requirement.controller';
import { exportTraceability, getTraceabilityGaps, getTraceabilityMatrix } from '../controllers/traceability.controller';
import { authenticate, requireRole } from '../middlewares/auth.middleware';

/**
 * Traceability and single-requirement routes. Mounted at /api, so `authenticate` is attached
 * PER ROUTE: a router-level guard would intercept unrelated /api requests
 * (e.g. /api/health) and answer 401. All authenticated roles, incl. VIEWER, may read.
 */
const router = Router();

const writers = requireRole(['ADMIN', 'QA_LEAD', 'QA_ENGINEER']);
const leads = requireRole(['ADMIN', 'QA_LEAD']);

router.get('/projects/:projectId/traceability', authenticate, getTraceabilityMatrix);
router.get('/projects/:projectId/traceability/gaps', authenticate, getTraceabilityGaps);
router.get('/projects/:projectId/traceability/export', authenticate, exportTraceability);
router.get('/projects/:projectId/requirements/quality', authenticate, getQualityForProject);

router.get('/requirements/:requirementId', authenticate, getRequirement);
router.patch('/requirements/:requirementId', authenticate, writers, patchRequirement);
router.delete('/requirements/:requirementId', authenticate, leads, removeRequirement);
router.get('/requirements/:requirementId/quality', authenticate, getQuality);
// Approval itself is limited to ADMIN and QA_LEAD in status-workflow.ts.
router.patch('/requirements/:requirementId/status', authenticate, writers, patchRequirementStatus);

const criteria = '/requirements/:requirementId/acceptance-criteria';
router.get(criteria, authenticate, getAcceptanceCriteria);
router.post(criteria, authenticate, writers, addAcceptanceCriterion);
router.patch(`${criteria}/:criterionId`, authenticate, writers, patchAcceptanceCriterion);
router.delete(`${criteria}/:criterionId`, authenticate, writers, removeAcceptanceCriterion);

export default router;
