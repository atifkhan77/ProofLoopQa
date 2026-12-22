import { Response } from 'express';
import type { Project } from '@proofloop/prisma';
import { AuthRequest } from '../middlewares/auth.middleware';
import * as configs from '../services/quality-gate/config.service';
import * as evaluations from '../services/quality-gate/evaluation.service';
import { notifySlack } from '../services/quality-gate/notification';
import { findOwnProject } from '../utils/access';
import { handleError } from '../utils/http-error';
import { pagingSchema } from '../validations/common.validation';
import { createEvaluationSchema, upsertQualityGateConfigSchema } from '../validations/quality-gate.validation';

type ProjectHandler = (req: AuthRequest, res: Response, project: Project) => Promise<void>;

/** Resolves the project of the URL within the caller's organization and maps errors to responses. */
const withProject = (run: ProjectHandler) => async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    await run(req, res, project);
  } catch (error) {
    handleError(error, res);
  }
};

export const getQualityGateConfig = withProject(async (_req, res, project) => {
  res.json(await configs.getConfig(project.id));
});

export const upsertQualityGateConfig = withProject(async (req, res, project) => {
  const data = upsertQualityGateConfigSchema.parse(req.body);
  res.json(await configs.saveConfig(req.user!, project.id, data));
});

/** Evaluates without saving. ?notify=true also posts the verdict to Slack (writers only, see routes). */
export const evaluateQualityGate = withProject(async (req, res, project) => {
  const result = await evaluations.evaluateProject(project.id);
  const notification = req.query.notify === 'true' ? await notifySlack(project, null, result) : undefined;
  res.json({ ...result, notification });
});

/** For pipelines: always 200, the verdict is in `status`, so that an outage is never read as a NO_GO. */
export const getQualityGateVerdict = withProject(async (_req, res, project) => {
  const { status, hasEvidence, blockingReasons, warnings } = await evaluations.evaluateProject(project.id);
  res.json({ projectId: project.id, status, hasEvidence, blockingReasons, warnings, evaluatedAt: new Date() });
});

export const createQualityGateEvaluation = withProject(async (req, res, project) => {
  const { releaseName = null, notify } = createEvaluationSchema.parse(req.body);
  const saved = await evaluations.saveEvaluation(req.user!, project.id, releaseName);
  const notification = notify ? await notifySlack(project, releaseName, saved) : undefined;
  res.status(201).json({ ...saved, notification });
});

export const listQualityGateEvaluations = withProject(async (req, res, project) => {
  const { total, items } = await evaluations.listEvaluations(project.id, pagingSchema.parse(req.query));
  res.setHeader('X-Total-Count', String(total));
  res.json(items);
});

export const getQualityGateEvaluation = withProject(async (req, res, project) => {
  const evaluation = await evaluations.getEvaluation(project.id, req.params.evaluationId);
  if (!evaluation) {
    res.status(404).json({ error: 'Evaluation not found' });
    return;
  }
  res.json(evaluation);
});
