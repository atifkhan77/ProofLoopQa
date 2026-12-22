import { Response } from 'express';
import { AuthRequest } from '../middlewares/auth.middleware';
import * as requirements from '../services/requirements/requirement.service';
import { getProjectQuality, getRequirementQuality } from '../services/requirements/quality.service';
import {
  acceptanceCriterionSchema,
  listModuleRequirementsQuerySchema,
  listProjectRequirementsQuerySchema,
  requirementSchema,
  requirementStatusSchema,
  updateRequirementSchema,
} from '../validations/requirement.validation';
import { findOwnProject } from '../utils/access';
import { handleError, isUniqueViolation } from '../utils/http-error';

type Handler = (req: AuthRequest, res: Response) => Promise<void>;

/** Wraps a handler with the module's error mapping: expected failures carry their own status. */
const handler = (run: Handler): Handler => async (req, res) => {
  try {
    await run(req, res);
  } catch (error) {
    if (error instanceof requirements.RequirementError) {
      res.status(error.httpStatus).json({ error: error.message });
      return;
    }
    handleError(error, res);
  }
};

const notFound = (entity: string) => new requirements.RequirementError(404, `${entity} not found`);

/** Current detail after a write; 404 when it was deleted meanwhile. */
async function sendDetail(req: AuthRequest, res: Response) {
  const requirement = await requirements.getRequirementDetail(req.params.requirementId, req.user!.organizationId);
  if (!requirement) throw notFound('Requirement');
  res.json(requirement);
}

export const createRequirement = handler(async (req, res) => {
  const data = requirementSchema.parse(req.body);
  const module = await requirements.findOwnModule(req.params.moduleId, req.user!.organizationId);
  if (!module) throw notFound('Module');
  try {
    res.status(201).json(await requirements.createRequirement(req.user!, module, data));
  } catch (error) {
    // Requirement has @@unique([projectId, reqId]) in schema.prisma.
    if (!isUniqueViolation(error)) throw error;
    res.status(409).json({ error: 'A requirement with this ID already exists in this project' });
  }
});

/**
 * A project's requirements sorted by reqId. Without `limit`: the minimal list the pickers of other
 * modules use. With `limit`: one page with status, module and counts, and X-Total-Count.
 */
export const getProjectRequirements = handler(async (req, res) => {
  const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
  if (!project) throw notFound('Project');
  const query = listProjectRequirementsQuerySchema.parse(req.query);
  if (query.limit === undefined) {
    res.json(await requirements.listRequirementOptions(project.id, query));
    return;
  }
  const { total, rows } = await requirements.listProjectRequirements(project.id, query);
  res.setHeader('X-Total-Count', String(total));
  res.json(rows);
});

export const getRequirements = handler(async (req, res) => {
  const module = await requirements.findOwnModule(req.params.moduleId, req.user!.organizationId);
  if (!module) throw notFound('Module');
  const query = listModuleRequirementsQuerySchema.parse(req.query);
  const { total, rows } = await requirements.listModuleRequirements(module.id, query);
  res.setHeader('X-Total-Count', String(total));
  res.json(rows);
});

export const getRequirement = handler(sendDetail);

export const patchRequirement = handler(async (req, res) => {
  const data = updateRequirementSchema.parse(req.body);
  await requirements.updateRequirement(req.user!, req.params.requirementId, data);
  await sendDetail(req, res);
});

export const patchRequirementStatus = handler(async (req, res) => {
  const { status } = requirementStatusSchema.parse(req.body);
  await requirements.changeRequirementStatus(req.user!, req.params.requirementId, status);
  await sendDetail(req, res);
});

export const removeRequirement = handler(async (req, res) => {
  await requirements.deleteRequirement(req.user!, req.params.requirementId);
  res.status(204).end();
});

export const getAcceptanceCriteria = handler(async (req, res) => {
  const requirement = await requirements.getRequirementDetail(req.params.requirementId, req.user!.organizationId);
  if (!requirement) throw notFound('Requirement');
  res.json(requirement.acceptanceCriteria);
});

export const addAcceptanceCriterion = handler(async (req, res) => {
  const { description } = acceptanceCriterionSchema.parse(req.body);
  res.status(201).json(await requirements.changeCriterion(req.user!, req.params.requirementId, { description }));
});

export const patchAcceptanceCriterion = handler(async (req, res) => {
  const { description } = acceptanceCriterionSchema.parse(req.body);
  const { requirementId, criterionId } = req.params;
  res.json(await requirements.changeCriterion(req.user!, requirementId, { criterionId, description }));
});

export const removeAcceptanceCriterion = handler(async (req, res) => {
  const { requirementId, criterionId } = req.params;
  await requirements.changeCriterion(req.user!, requirementId, { criterionId, description: null });
  res.status(204).end();
});

export const getQuality = handler(async (req, res) => {
  const report = await getRequirementQuality(req.params.requirementId, req.user!.organizationId);
  if (!report) throw notFound('Requirement');
  res.json(report);
});

export const getQualityForProject = handler(async (req, res) => {
  const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
  if (!project) throw notFound('Project');
  res.json(await getProjectQuality(project.id));
});
