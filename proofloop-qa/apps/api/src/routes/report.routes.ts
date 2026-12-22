import { Router } from 'express';
import { exportProjectReport, getProjectReports } from '../controllers/report.controller';
import { authenticate } from '../middlewares/auth.middleware';

const router = Router();

// Read-only, all authenticated roles.
router.get('/projects/:projectId/reports', authenticate, getProjectReports);
router.get('/projects/:projectId/reports/export', authenticate, exportProjectReport);

export default router;
