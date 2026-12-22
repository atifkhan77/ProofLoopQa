import { Router } from 'express';
import { compareTestCycles, getStability, proposeSelection } from '../controllers/regression.controller';
import { authenticate } from '../middlewares/auth.middleware';

/** Mounted at /api. Attach `authenticate` per route: router.use would guard every /api request. */
const router = Router();

// POST only because the change set can be too long for a URL. Nothing is stored, so VIEWER may use
// it; creating a cycle from the proposal is POST /projects/:id/test-cycles (writers).
router.post('/projects/:projectId/regression/selection', authenticate, proposeSelection);
router.get('/projects/:projectId/regression/stability', authenticate, getStability);
router.get('/projects/:projectId/regression/compare', authenticate, compareTestCycles);

export default router;
