import { Router } from 'express';
import {
  createModule, createProject, getDashboard, getDeletionImpact, getModules, getProjectById, getProjectMembers, getProjects,
  patchProject, removeProject,
} from '../controllers/project.controller';
import { getProjectRequirements } from '../controllers/requirement.controller';
import { authenticate, requireRole } from '../middlewares/auth.middleware';

const router = Router();
const leads = requireRole(['ADMIN', 'QA_LEAD']);

// All routes require a valid session
router.use(authenticate);

// Viewers can read; Admins and Leads can create, edit and delete projects
router.get('/', getProjects);
router.post('/', leads, createProject);

// Before /:projectId, so that "dashboard" is never taken for a project ID.
router.get('/dashboard/summary', getDashboard);

router.get('/:projectId', getProjectById);
router.patch('/:projectId', leads, patchProject);
router.delete('/:projectId', leads, removeProject);
router.get('/:projectId/deletion-impact', leads, getDeletionImpact);
router.get('/:projectId/members', getProjectMembers);

// Flat requirement list for the project (read-only, all roles). Mounted here
// (/api/projects) so the URL is /api/projects/:projectId/requirements.
router.get('/:projectId/requirements', getProjectRequirements);

// Engineers, Leads, and Admins can create modules
router.get('/:projectId/modules', getModules);
router.post('/:projectId/modules', requireRole(['ADMIN', 'QA_LEAD', 'QA_ENGINEER']), createModule);

export default router;
