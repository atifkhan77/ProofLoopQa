import { Response } from 'express';
import type { ApiRequest } from '@proofloop/prisma';
import { prisma } from '../db';
import { AuthRequest } from '../middlewares/auth.middleware';
import {
  createApiCollectionSchema,
  createApiRequestSchema,
  importOpenApiSchema,
  previewImportSchema,
  reorderRequestsSchema,
  updateApiCollectionSchema,
} from '../validations/api-intelligence.validation';
import { diffFields, recordAudit } from '../services/audit.service';
import { findRawCredentials } from '../services/api-intelligence/credential-warnings';
import { OpenApiImportError, parseOpenApi } from '../services/api-intelligence/openapi-import';
import {
  createCollectionWithRequests,
  createRequest,
  deleteRequest,
  duplicateRequest,
  reorderRequests,
  updateRequest,
} from '../services/api-intelligence/request.service';
import { findOwnProject } from '../utils/access';
import { handleError, isUniqueViolation } from '../utils/http-error';
import { redactApiRequest } from '../utils/redact';

const DUPLICATE_COLLECTION = 'An API Collection with this name already exists in this project';

const findOwnCollection = (collectionId: string, organizationId: string) =>
  prisma.apiCollection.findFirst({ where: { id: collectionId, project: { organizationId } } });

const findOwnRequest = (requestId: string, organizationId: string) =>
  prisma.apiRequest.findFirst({
    where: { id: requestId, collection: { project: { organizationId } } },
    include: { collection: { select: { projectId: true } } },
  });

/** Non-blocking hint about literal credentials (API-05). */
const withWarnings = (request: ApiRequest) => ({ ...request, warnings: findRawCredentials(request) });

const notFound = (res: Response, entity: string) => {
  res.status(404).json({ error: `${entity} not found` });
};

function handleCollectionError(error: unknown, res: Response): void {
  if (isUniqueViolation(error)) {
    res.status(409).json({ error: DUPLICATE_COLLECTION });
    return;
  }
  if (error instanceof OpenApiImportError) {
    res.status(400).json({ error: error.message });
    return;
  }
  handleError(error, res);
}

// ---------- Collections ----------

export const createApiCollection = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const data = createApiCollectionSchema.parse(req.body);
    const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
    if (!project) return notFound(res, 'Project');

    const collection = await prisma.$transaction(async (tx) => {
      const created = await tx.apiCollection.create({
        data: { name: data.name, description: data.description || null, projectId: project.id },
      });
      await recordAudit(
        req.user!,
        { action: 'api_collection.created', entityType: 'ApiCollection', entityId: created.id, projectId: project.id, details: { name: created.name } },
        tx,
      );
      return created;
    });
    res.status(201).json(collection);
  } catch (error) {
    handleCollectionError(error, res);
  }
};

export const getApiCollections = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
    if (!project) return notFound(res, 'Project');

    const collections = await prisma.apiCollection.findMany({
      where: { projectId: project.id },
      include: { _count: { select: { requests: true } } },
      orderBy: { name: 'asc' },
    });
    res.json(collections);
  } catch (error) {
    handleError(error, res);
  }
};

/** GET /api-collections/:collectionId — collection with parent project name (for the builder page). */
export const getApiCollection = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const collection = await prisma.apiCollection.findFirst({
      where: { id: req.params.collectionId, project: { organizationId: req.user!.organizationId } },
      include: {
        project: { select: { id: true, name: true } },
        _count: { select: { requests: true } },
      },
    });
    if (!collection) return notFound(res, 'API Collection');
    res.json(collection);
  } catch (error) {
    handleError(error, res);
  }
};

export const updateApiCollection = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const data = updateApiCollectionSchema.parse(req.body);
    const before = await findOwnCollection(req.params.collectionId, req.user!.organizationId);
    if (!before) return notFound(res, 'API Collection');

    const collection = await prisma.$transaction(async (tx) => {
      const after = await tx.apiCollection.update({
        where: { id: before.id },
        data: { name: data.name, description: data.description === undefined ? undefined : data.description || null },
      });
      await recordAudit(
        req.user!,
        {
          action: 'api_collection.updated',
          entityType: 'ApiCollection',
          entityId: after.id,
          projectId: after.projectId,
          details: diffFields(before, after, ['name', 'description']),
        },
        tx,
      );
      return after;
    });
    res.json(collection);
  } catch (error) {
    handleCollectionError(error, res);
  }
};

/** Also deletes its requests, their executions and the run history (cascade). */
export const deleteApiCollection = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const collection = await findOwnCollection(req.params.collectionId, req.user!.organizationId);
    if (!collection) return notFound(res, 'API Collection');

    await prisma.$transaction(async (tx) => {
      await tx.apiCollection.delete({ where: { id: collection.id } });
      await recordAudit(
        req.user!,
        { action: 'api_collection.deleted', entityType: 'ApiCollection', entityId: collection.id, projectId: collection.projectId, details: { name: collection.name } },
        tx,
      );
    });
    res.status(204).end();
  } catch (error) {
    handleError(error, res);
  }
};

// ---------- Requests ----------

export const createApiRequest = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const data = createApiRequestSchema.parse(req.body);
    const collection = await findOwnCollection(req.params.collectionId, req.user!.organizationId);
    if (!collection) return notFound(res, 'API Collection');
    res.status(201).json(withWarnings(await createRequest(req.user!, collection, data)));
  } catch (error) {
    handleError(error, res);
  }
};

export const getApiRequests = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const collection = await findOwnCollection(req.params.collectionId, req.user!.organizationId);
    if (!collection) return notFound(res, 'API Collection');

    const requests = await prisma.apiRequest.findMany({
      where: { collectionId: collection.id },
      orderBy: { sequenceNumber: 'asc' },
    });

    // Defense in depth (API-05): VIEWERs never receive credential values.
    res.json(req.user!.role === 'VIEWER' ? requests.map(redactApiRequest) : requests.map(withWarnings));
  } catch (error) {
    handleError(error, res);
  }
};

/** PUT: the builder always sends the complete request; omitted fields go back to their defaults. */
export const updateApiRequest = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const data = createApiRequestSchema.parse(req.body);
    const found = await findOwnRequest(req.params.requestId, req.user!.organizationId);
    if (!found) return notFound(res, 'API Request');
    const { collection, ...before } = found;
    res.json(withWarnings(await updateRequest(req.user!, before, collection.projectId, data)));
  } catch (error) {
    handleError(error, res);
  }
};

export const deleteApiRequest = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const found = await findOwnRequest(req.params.requestId, req.user!.organizationId);
    if (!found) return notFound(res, 'API Request');
    await deleteRequest(req.user!, found, found.collection.projectId);
    res.status(204).end();
  } catch (error) {
    handleError(error, res);
  }
};

export const duplicateApiRequest = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const found = await findOwnRequest(req.params.requestId, req.user!.organizationId);
    if (!found) return notFound(res, 'API Request');
    res.status(201).json(withWarnings(await duplicateRequest(req.user!, found, found.collection.projectId)));
  } catch (error) {
    handleError(error, res);
  }
};

export const reorderApiRequests = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { requestIds } = reorderRequestsSchema.parse(req.body);
    const collection = await findOwnCollection(req.params.collectionId, req.user!.organizationId);
    if (!collection) return notFound(res, 'API Collection');

    if (!(await reorderRequests(req.user!, collection, requestIds))) {
      res.status(409).json({ error: 'The requests of this collection have changed. Reload and try again.' });
      return;
    }
    res.status(204).end();
  } catch (error) {
    handleError(error, res);
  }
};

// ---------- OpenAPI import ----------

export const previewOpenApiImport = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { document } = previewImportSchema.parse(req.body);
    const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
    if (!project) return notFound(res, 'Project');

    const { operations, ...summary } = parseOpenApi(document);
    res.json({
      ...summary,
      operations: operations.map(({ key, request }) => ({
        key,
        name: request.name,
        method: request.method,
        endpoint: request.endpoint,
        assertionCount: request.assertions?.length ?? 0,
        hasBody: request.body !== undefined && request.body !== null,
      })),
    });
  } catch (error) {
    handleCollectionError(error, res);
  }
};

/** The document is parsed again: the preview shown in the browser is never trusted as input. */
export const importOpenApi = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { document, name, operations: selected } = importOpenApiSchema.parse(req.body);
    const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
    if (!project) return notFound(res, 'Project');

    const parsed = parseOpenApi(document);
    const keys = selected && new Set(selected);
    const chosen = parsed.operations.filter((o) => !keys || keys.has(o.key));
    if (keys && chosen.length !== keys.size) {
      res.status(400).json({ error: 'Validation failed', details: { operations: ['An operation is not part of the document'] } });
      return;
    }
    const collection = await createCollectionWithRequests(
      req.user!,
      project.id,
      { name, description: parsed.description },
      chosen.map((o) => o.request),
    );
    res.status(201).json(collection);
  } catch (error) {
    handleCollectionError(error, res);
  }
};
