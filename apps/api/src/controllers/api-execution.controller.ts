import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../middlewares/auth.middleware';
import { closeStaleRuns, createRun, MAX_RUN_REQUESTS, processRun } from '../services/api-intelligence/collection-run.service';
import { toExecutionView } from '../services/api-intelligence/execution-view';
import { executeRequest, findRunEnvironment, toExecutionData, type RunEnvironment } from '../services/api-intelligence/execution.service';
import { handleError } from '../utils/http-error';
import { executeApiRequestSchema, startCollectionRunSchema } from '../validations/api-intelligence.validation';
import { pagingSchema } from '../validations/common.validation';

const withEnvironmentName = { environment: { select: { name: true } } } as const;

/** Loads the chosen environment; `undefined` = a 400 has been sent. '' or omitted = none. */
async function loadEnvironment(res: Response, environmentId: string | undefined, projectId: string): Promise<RunEnvironment | null | undefined> {
  if (!environmentId) return null;
  const environment = await findRunEnvironment(environmentId, projectId);
  if (environment) return environment;
  res.status(400).json({ error: 'Validation failed', details: { environmentId: ['Invalid environment for this project'] } });
  return undefined;
}

export const executeApiRequest = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { environmentId } = executeApiRequestSchema.parse(req.body ?? {});
    const apiRequest = await prisma.apiRequest.findFirst({
      where: { id: req.params.requestId, collection: { project: { organizationId: req.user!.organizationId } } },
      include: { collection: { select: { projectId: true } } },
    });
    if (!apiRequest) {
      res.status(404).json({ error: 'API Request not found' });
      return;
    }

    const environment = await loadEnvironment(res, environmentId, apiRequest.collection.projectId);
    if (environment === undefined) return;

    const outcome = await executeRequest(apiRequest, environment);
    if (outcome.kind === 'rejected') {
      res.status(outcome.status).json({ error: outcome.message });
      return;
    }
    const execution = await prisma.apiExecution.create({
      data: toExecutionData(apiRequest.id, environment?.id ?? null, outcome.record),
      include: withEnvironmentName,
    });
    res.status(201).json(execution);
  } catch (error) {
    handleError(error, res);
  }
};

/**
 * GET /api-executions/:executionId — for polling. Execution is currently synchronous, so a
 * run returned by POST .../execute is already final; this endpoint also serves history/reload.
 */
export const getApiExecution = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const execution = await prisma.apiExecution.findFirst({
      where: {
        id: req.params.executionId,
        request: { collection: { project: { organizationId: req.user!.organizationId } } },
      },
      include: withEnvironmentName,
    });
    if (!execution) {
      res.status(404).json({ error: 'Execution not found' });
      return;
    }
    res.json(toExecutionView(execution, req.user!.role));
  } catch (error) {
    handleError(error, res);
  }
};

/** Newest first. Without bodies and headers (up to 1 MB each): GET /api-executions/:id has them. */
export const getRequestExecutions = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { limit, offset } = pagingSchema.parse(req.query);
    const apiRequest = await prisma.apiRequest.findFirst({
      where: { id: req.params.requestId, collection: { project: { organizationId: req.user!.organizationId } } },
      select: { id: true },
    });
    if (!apiRequest) {
      res.status(404).json({ error: 'API Request not found' });
      return;
    }
    const where = { requestId: apiRequest.id };
    const [total, executions] = await Promise.all([
      prisma.apiExecution.count({ where }),
      prisma.apiExecution.findMany({
        where,
        omit: { responseBody: true, responseHeaders: true, assertionResults: true },
        include: withEnvironmentName,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
        skip: offset,
      }),
    ]);
    res.setHeader('X-Total-Count', String(total));
    res.json(executions.map((e) => toExecutionView(e, req.user!.role)));
  } catch (error) {
    handleError(error, res);
  }
};

// ---------- Collection runs ----------

const runSummary = {
  ...withEnvironmentName,
  triggeredBy: { select: { id: true, firstName: true, lastName: true } },
} as const;

/** 202: the run continues in the background; GET /api-collection-runs/:runId shows its progress. */
export const startCollectionRun = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { environmentId, stopOnFailure } = startCollectionRunSchema.parse(req.body ?? {});
    const collection = await prisma.apiCollection.findFirst({
      where: { id: req.params.collectionId, project: { organizationId: req.user!.organizationId } },
      include: { requests: { orderBy: { sequenceNumber: 'asc' }, take: MAX_RUN_REQUESTS + 1 } },
    });
    if (!collection) {
      res.status(404).json({ error: 'API Collection not found' });
      return;
    }
    if (collection.requests.length === 0) {
      res.status(400).json({ error: 'This collection has no requests to run' });
      return;
    }
    if (collection.requests.length > MAX_RUN_REQUESTS) {
      res.status(400).json({ error: `A collection run is limited to ${MAX_RUN_REQUESTS} requests. Split this collection to run it.` });
      return;
    }
    const environment = await loadEnvironment(res, environmentId, collection.projectId);
    if (environment === undefined) return;

    const run = await createRun(req.user!, collection.id, environment?.id ?? null);
    void processRun(run, req.user!.organizationId, { requests: collection.requests, environment, stopOnFailure });
    res.status(202).json({ ...run, requestCount: collection.requests.length });
  } catch (error) {
    handleError(error, res);
  }
};

export const getCollectionRuns = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { limit, offset } = pagingSchema.parse(req.query);
    const collection = await prisma.apiCollection.findFirst({
      where: { id: req.params.collectionId, project: { organizationId: req.user!.organizationId } },
      select: { id: true },
    });
    if (!collection) {
      res.status(404).json({ error: 'API Collection not found' });
      return;
    }
    await closeStaleRuns(collection.id);
    const where = { collectionId: collection.id };
    const [total, runs] = await Promise.all([
      prisma.apiCollectionRun.count({ where }),
      prisma.apiCollectionRun.findMany({
        where,
        include: runSummary,
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        take: limit,
        skip: offset,
      }),
    ]);
    res.setHeader('X-Total-Count', String(total));
    res.json(runs);
  } catch (error) {
    handleError(error, res);
  }
};

export const getCollectionRun = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const run = await prisma.apiCollectionRun.findFirst({
      where: { id: req.params.runId, collection: { project: { organizationId: req.user!.organizationId } } },
      include: {
        ...runSummary,
        executions: {
          omit: { responseBody: true, responseHeaders: true },
          include: { request: { select: { name: true, method: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!run) {
      res.status(404).json({ error: 'Collection run not found' });
      return;
    }
    res.json({ ...run, executions: run.executions.map((e) => toExecutionView(e, req.user!.role)) });
  } catch (error) {
    handleError(error, res);
  }
};
