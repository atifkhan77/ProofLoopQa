import { Response } from 'express';
import { AuthRequest } from '../middlewares/auth.middleware';
import { bulkChange } from '../services/test-cases/bulk.service';
import { TestCaseError } from '../services/test-cases/errors';
import { importCsv } from '../services/test-cases/import.service';
import { exportCsv, listTags, listTestCases } from '../services/test-cases/list.service';
import * as service from '../services/test-cases/test-case.service';
import { findOwnProject } from '../utils/access';
import { handleError, isUniqueViolation } from '../utils/http-error';
import {
  bulkTestCaseSchema,
  createTestCaseSchema,
  importQuerySchema,
  listTestCasesQuerySchema,
  testCaseFilterSchema,
  updateTestCaseSchema,
} from '../validations/test-case.validation';

type Handler = (req: AuthRequest, res: Response) => Promise<void>;

/** Turns expected failures into their status; everything else goes to the shared handler. */
const handle =
  (action: Handler): Handler =>
  async (req, res) => {
    try {
      await action(req, res);
    } catch (error) {
      if (error instanceof TestCaseError) {
        res.status(error.status).json({ error: error.message, ...error.body });
        return;
      }
      handleError(error, res);
    }
  };

/** Project in the caller's organization; other tenants' projects answer 404. */
async function ownProjectId(req: AuthRequest): Promise<string> {
  const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
  if (!project) throw new TestCaseError(404, 'Project not found');
  return project.id;
}

export const createTestCase = handle(async (req, res) => {
  const data = createTestCaseSchema.parse(req.body);
  const projectId = await ownProjectId(req);
  try {
    res.status(201).json(await service.createTestCase(req.user!, projectId, data));
  } catch (error) {
    // Step numbers are server-assigned and unique, so P2002 here is the
    // @@unique([projectId, tcId]) constraint.
    if (!isUniqueViolation(error)) throw error;
    throw new TestCaseError(409, 'A Test Case with this ID already exists in this project');
  }
});

export const getProjectTestCases = handle(async (req, res) => {
  const projectId = await ownProjectId(req);
  const { rows, total } = await listTestCases(projectId, listTestCasesQuerySchema.parse(req.query));
  if (total !== null) res.setHeader('X-Total-Count', String(total));
  res.json(rows);
});

export const getProjectTags = handle(async (req, res) => {
  res.json(await listTags(await ownProjectId(req)));
});

export const lintProjectTestCases = handle(async (req, res) => {
  res.json(await service.lintProjectTestCases(await ownProjectId(req)));
});

export const bulkChangeTestCases = handle(async (req, res) => {
  const input = bulkTestCaseSchema.parse(req.body);
  res.json(await bulkChange(req.user!, await ownProjectId(req), input));
});

export const exportTestCases = handle(async (req, res) => {
  const filter = testCaseFilterSchema.parse(req.query);
  const csv = await exportCsv(await ownProjectId(req), filter);
  res.setHeader('Content-Disposition', 'attachment; filename="test-cases.csv"');
  res.type('text/csv').send(csv);
});

export const importTestCases = handle(async (req, res) => {
  const { dryRun } = importQuerySchema.parse(req.query);
  const projectId = await ownProjectId(req);
  // express.text leaves the body alone when it is missing or has another content type.
  if (typeof req.body !== 'string') throw new TestCaseError(400, 'Send the CSV file as text/csv');
  const result = await importCsv(req.user!, projectId, req.body, dryRun);
  res.status(dryRun ? 200 : 201).json(result);
});

export const getTestCaseById = handle(async (req, res) => {
  res.json(await service.getTestCase(req.user!, req.params.testCaseId));
});

export const updateTestCase = handle(async (req, res) => {
  const data = updateTestCaseSchema.parse(req.body);
  res.json(await service.updateTestCase(req.user!, req.params.testCaseId, data));
});

export const deleteTestCase = handle(async (req, res) => {
  await service.deleteTestCase(req.user!, req.params.testCaseId);
  res.status(204).send();
});

export const duplicateTestCase = handle(async (req, res) => {
  res.status(201).json(await service.duplicateTestCase(req.user!, req.params.testCaseId));
});

export const getTestCaseHistory = handle(async (req, res) => {
  res.json(await service.getHistory(req.user!, req.params.testCaseId));
});

export const lintTestCase = handle(async (req, res) => {
  res.json(await service.lintOne(req.user!, req.params.testCaseId));
});
