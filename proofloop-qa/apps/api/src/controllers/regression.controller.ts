import type { AuthRequest } from '../middlewares/auth.middleware';
import * as service from '../services/regression/regression.service';
import { handle, notFound } from '../services/test-cycles/errors';
import { findOwnProject } from '../utils/access';
import { compareQuerySchema, selectionSchema } from '../validations/regression.validation';

/** Project in the caller's organization; other tenants' projects answer 404. */
async function ownProjectId(req: AuthRequest): Promise<string> {
  const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
  if (!project) throw notFound('Project');
  return project.id;
}

export const proposeSelection = handle(async (req, res) => {
  const input = selectionSchema.parse(req.body);
  res.json(await service.proposeSuite(await ownProjectId(req), input));
});

export const getStability = handle(async (req, res) => {
  res.json(await service.getStability(await ownProjectId(req)));
});

export const compareTestCycles = handle(async (req, res) => {
  const { base, target } = compareQuerySchema.parse(req.query);
  res.json(await service.getComparison(await ownProjectId(req), base, target));
});
