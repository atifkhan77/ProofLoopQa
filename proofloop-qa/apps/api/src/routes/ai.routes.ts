import { Router } from 'express';
import { authenticate, requireRole } from '../middlewares/auth.middleware';
import {
  generateTestCases,
  getAiStatus,
  getCoverageSuggestions,
  saveTestCaseDrafts,
} from '../controllers/ai.controller';
import { generationRateLimiter } from '../services/ai/generation-limiter';

const router = Router();
const writers = requireRole(['ADMIN', 'QA_LEAD', 'QA_ENGINEER']);

// AI QA Brain: drafts are generated, reviewed by a person, then saved.
router.get('/ai/status', authenticate, getAiStatus);
router.get('/projects/:projectId/ai/coverage-suggestions', authenticate, getCoverageSuggestions);
router.post('/requirements/:requirementId/ai/generate-test-cases', authenticate, writers, generationRateLimiter, generateTestCases);
router.post('/ai/generate-test-cases', authenticate, writers, generationRateLimiter, generateTestCases);
router.post('/requirements/:requirementId/ai/test-cases', authenticate, writers, saveTestCaseDrafts);

export default router;
