import type { Response } from 'express';
import type { AuthRequest } from '../middlewares/auth.middleware';
import { handler, RootCauseError } from '../services/root-cause/http';
import * as rootCause from '../services/root-cause/root-cause.service';
import * as insights from '../services/root-cause/run-insights.service';
import { analyseSchema, clusterQuerySchema, pageQuerySchema } from '../validations/root-cause.validation';

/** GET ?refresh=true used to overwrite the stored analysis. Reads no longer do that. */
function refuseRefresh(req: AuthRequest, res: Response): void {
  if (req.query.refresh !== 'true') return;
  if (req.user!.role === 'VIEWER') throw new RootCauseError(403, 'Forbidden: Insufficient permissions to generate an analysis');
  res.setHeader('Allow', 'POST');
  throw new RootCauseError(405, 'Use POST on this URL to analyse again');
}

export const getDefectRootCause = handler(async (req, res) => {
  refuseRefresh(req, res);
  res.json(await rootCause.readDefectAnalysis(req.user!, req.params.defectId));
});

export const analyseDefect = handler(async (req, res) => {
  const { useAi } = analyseSchema.parse(req.body ?? {});
  res.json(await rootCause.analyseDefectById(req.user!, req.params.defectId, useAi));
});

export const getExecutionRootCause = handler(async (req, res) => {
  refuseRefresh(req, res);
  res.json(await rootCause.readRunAnalysis(req.user!, req.params.executionId));
});

export const analyseExecution = handler(async (req, res) => {
  const { useAi } = analyseSchema.parse(req.body ?? {});
  res.json(await rootCause.analyseRunById(req.user!, req.params.executionId, useAi));
});

export const getRunComparison = handler(async (req, res) => {
  res.json(await insights.compareWithLastPass(req.user!, req.params.executionId));
});

export const getFailedRuns = handler(async (req, res) => {
  const { total, items } = await insights.listFailedRuns(req.user!, req.params.projectId, pageQuerySchema.parse(req.query));
  res.setHeader('X-Total-Count', String(total));
  res.json(items);
});

export const getFailureClusters = handler(async (req, res) => {
  res.json(await insights.getClusters(req.user!, req.params.projectId, clusterQuerySchema.parse(req.query)));
});
