import { Router } from 'express';
import {
  createApiCollection,
  getApiCollections,
  getApiCollection,
  createApiRequest,
  getApiRequests,
  updateApiCollection,
  deleteApiCollection,
  updateApiRequest,
  deleteApiRequest,
  duplicateApiRequest,
  reorderApiRequests,
  previewOpenApiImport,
  importOpenApi,
} from '../controllers/api-intelligence.controller';
import {
  executeApiRequest,
  getApiExecution,
  getRequestExecutions,
  startCollectionRun,
  getCollectionRuns,
  getCollectionRun,
} from '../controllers/api-execution.controller';
import { authenticate, requireRole } from '../middlewares/auth.middleware';
import { executionRateLimiter } from '../middlewares/rate-limiter';

/**
 * Mounted at /api. `authenticate` is attached PER ROUTE (not router.use) so this
 * router does not intercept unrelated /api requests such as /api/health (ISSUE-LOG P1).
 */
const router = Router();

const writers = requireRole(['ADMIN', 'QA_LEAD', 'QA_ENGINEER']);
/** Deleting a collection removes everything inside it. */
const leads = requireRole(['ADMIN', 'QA_LEAD']);

// API collections (per project)
router.get('/projects/:projectId/api-collections', authenticate, getApiCollections);
router.post('/projects/:projectId/api-collections', authenticate, writers, createApiCollection);

// OpenAPI 3 import: preview (nothing stored), then save
router.post('/projects/:projectId/api-collections/import/preview', authenticate, writers, previewOpenApiImport);
router.post('/projects/:projectId/api-collections/import', authenticate, writers, importOpenApi);

router.get('/api-collections/:collectionId', authenticate, getApiCollection);
router.patch('/api-collections/:collectionId', authenticate, writers, updateApiCollection);
router.delete('/api-collections/:collectionId', authenticate, leads, deleteApiCollection);

// API requests (per collection)
router.get('/api-collections/:collectionId/requests', authenticate, getApiRequests);
router.post('/api-collections/:collectionId/requests', authenticate, writers, createApiRequest);
router.put('/api-collections/:collectionId/requests/order', authenticate, writers, reorderApiRequests);
router.put('/api-requests/:requestId', authenticate, writers, updateApiRequest);
router.delete('/api-requests/:requestId', authenticate, writers, deleteApiRequest);
router.post('/api-requests/:requestId/duplicate', authenticate, writers, duplicateApiRequest);
router.get('/api-requests/:requestId/executions', authenticate, getRequestExecutions);

// Execute a stored request (server-side HTTP call, SSRF-guarded)
// Limiter AFTER authenticate: it is keyed by organization (API-30).
router.post('/api-requests/:requestId/execute', authenticate, writers, executionRateLimiter, executeApiRequest);

// Run a whole collection in order. The limiter counts the first request, the service the others.
router.post('/api-collections/:collectionId/runs', authenticate, writers, executionRateLimiter, startCollectionRun);
router.get('/api-collections/:collectionId/runs', authenticate, getCollectionRuns);
router.get('/api-collection-runs/:runId', authenticate, getCollectionRun);

// Read one execution (polling / reload). Environments come from the existing
// GET /projects/:projectId/environments (the builder already knows the project id).
router.get('/api-executions/:executionId', authenticate, getApiExecution);

export default router;
