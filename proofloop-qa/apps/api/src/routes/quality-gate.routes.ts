import { Router, type NextFunction, type Response } from 'express';
import {
  createQualityGateEvaluation,
  evaluateQualityGate,
  getQualityGateConfig,
  getQualityGateEvaluation,
  getQualityGateVerdict,
  listQualityGateEvaluations,
  upsertQualityGateConfig,
} from '../controllers/quality-gate.controller';
import { authenticate, requireRole, type AuthRequest } from '../middlewares/auth.middleware';

const router = Router();

const leadsAndAdmins = requireRole(['ADMIN', 'QA_LEAD']);
const writers = requireRole(['ADMIN', 'QA_LEAD', 'QA_ENGINEER']);

/** Reading the gate is open to every role; notify=true posts to the team's Slack channel (SEC-06). */
const writersIfNotifying = (req: AuthRequest, res: Response, next: NextFunction) =>
  req.query.notify === 'true' ? writers(req, res, next) : next();

const gate = '/projects/:projectId/quality-gate';

router.get(`${gate}/evaluate`, authenticate, writersIfNotifying, evaluateQualityGate);
router.get(`${gate}/verdict`, authenticate, getQualityGateVerdict);
router.get(`${gate}/config`, authenticate, getQualityGateConfig);
router.put(`${gate}/config`, authenticate, leadsAndAdmins, upsertQualityGateConfig);
router.get(`${gate}/evaluations`, authenticate, listQualityGateEvaluations);
router.post(`${gate}/evaluations`, authenticate, writers, createQualityGateEvaluation);
router.get(`${gate}/evaluations/:evaluationId`, authenticate, getQualityGateEvaluation);

export default router;
