import type { AuthRequest } from '../middlewares/auth.middleware';
import * as cycles from '../services/test-cycles/cycle.service';
import { handle, notFound } from '../services/test-cycles/errors';
import * as executions from '../services/test-cycles/execution.service';
import { findOwnProject } from '../utils/access';
import {
  addTestCasesToCycleSchema,
  bulkRecordSchema,
  copyTestCycleSchema,
  createTestCycleSchema,
  listTestCyclesQuerySchema,
  recordExecutionSchema,
  updateTestCycleSchema,
} from '../validations/test-cycle.validation';

/** Project in the caller's organization; other tenants' projects answer 404. */
async function ownProjectId(req: AuthRequest): Promise<string> {
  const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
  if (!project) throw notFound('Project');
  return project.id;
}

/** Newest first. With `limit`, X-Total-Count holds the number of matching cycles. */
export const getProjectTestCycles = handle(async (req, res) => {
  const projectId = await ownProjectId(req);
  const { cycles: rows, total } = await cycles.listCycles(projectId, listTestCyclesQuerySchema.parse(req.query));
  if (total !== null) res.setHeader('X-Total-Count', String(total));
  res.json(rows);
});

export const getTestCycleSummary = handle(async (req, res) => {
  res.json(await cycles.summarizeCycles(await ownProjectId(req)));
});

export const createTestCycle = handle(async (req, res) => {
  const data = createTestCycleSchema.parse(req.body);
  res.status(201).json(await cycles.createCycle(req.user!, await ownProjectId(req), data));
});

export const getTestCycleById = handle(async (req, res) => {
  res.json(await cycles.getCycle(req.user!, req.params.id));
});

export const updateTestCycle = handle(async (req, res) => {
  res.json(await cycles.updateCycle(req.user!, req.params.id, updateTestCycleSchema.parse(req.body)));
});

export const deleteTestCycle = handle(async (req, res) => {
  await cycles.deleteCycle(req.user!, req.params.id);
  res.status(204).send();
});

export const cloneTestCycle = handle(async (req, res) => {
  const { name } = copyTestCycleSchema.parse(req.body ?? {});
  res.status(201).json(await cycles.copyCycle(req.user!, req.params.id, 'ALL', name));
});

export const rerunFailedTests = handle(async (req, res) => {
  const { name } = copyTestCycleSchema.parse(req.body ?? {});
  res.status(201).json(await cycles.copyCycle(req.user!, req.params.id, 'FAILED', name));
});

export const addTestCasesToCycle = handle(async (req, res) => {
  const { testCaseIds } = addTestCasesToCycleSchema.parse(req.body);
  res.json(await executions.addTestCases(req.user!, req.params.id, testCaseIds));
});

export const removeTestCaseFromCycle = handle(async (req, res) => {
  await executions.removeTestCase(req.user!, req.params.id, req.params.testCaseId);
  res.status(204).send();
});

export const recordBulkResults = handle(async (req, res) => {
  const { updated } = await executions.recordAll(req.user!, req.params.id, bulkRecordSchema.parse(req.body));
  res.json({ updatedCount: updated.length });
});

export const recordExecution = handle(async (req, res) => {
  const data = recordExecutionSchema.parse(req.body);
  const updated = await executions.recordResult(req.user!, req.params.executionId, data);
  res.json({ ...updated, suggestDefect: data.status === 'FAILED' });
});
