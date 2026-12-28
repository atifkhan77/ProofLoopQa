import { Router } from 'express';
import { authenticate } from '../middlewares/auth.middleware';
import {
  getProjectEvidence,
  getExecutionEvidence,
  downloadArtifact,
} from '../controllers/evidence.controller';

const router = Router();

// Evidence Explorer
router.get(
  '/projects/:projectId/evidence',
  authenticate,
  getProjectEvidence
);

router.get(
  '/automation/executions/:executionId/evidence',
  authenticate,
  getExecutionEvidence
);

// Traces need a writer role: decided per file in evidence.service.ts.
router.get(
  '/automation/executions/:executionId/artifacts/:artifactId',
  authenticate,
  downloadArtifact
);

export default router;
