import type { Response } from 'express';
import { prisma } from '../db';
import type { AuthRequest } from '../middlewares/auth.middleware';
import { risksToCsv } from '../services/risks/csv';
import {
  createRiskFor,
  deleteRiskById,
  getRisk,
  getRiskHistory,
  listRisks,
  loadRisksForAnalysis,
  updateRiskById,
} from '../services/risks/risk.service';
import { buildRiskSummary, rankRequirementExposure } from '../services/risks/summary';
import { findOwnProject } from '../utils/access';
import { handleError } from '../utils/http-error';
import { createRiskSchema, listRisksQuerySchema, updateRiskSchema } from '../validations/risk.validation';

export { calculateRiskLevel, type RiskLevel } from '../services/risks/scoring';

const notFound = (res: Response, entity: string) => {
  res.status(404).json({ error: `${entity} not found` });
};

export const createRisk = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const data = createRiskSchema.parse(req.body);

    // Requirement must belong to the caller's organization.
    const requirement = await prisma.requirement.findFirst({
      where: { id: req.params.requirementId, project: { organizationId: req.user!.organizationId } },
      select: { id: true, projectId: true },
    });
    if (!requirement) return notFound(res, 'Requirement');

    res.status(201).json(await createRiskFor(req.user!, requirement, data));
  } catch (error) {
    handleError(error, res);
  }
};

/** Project risk register, highest score first by default. With `limit`, X-Total-Count holds the match count. */
export const getProjectRisks = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
    if (!project) return notFound(res, 'Project');

    const { sort, order, limit, offset, ...filter } = listRisksQuerySchema.parse(req.query);
    const page = limit === undefined ? undefined : { limit, offset };
    const { risks, total } = await listRisks(project.id, filter, { sort, order }, page);
    if (total !== null) res.setHeader('X-Total-Count', String(total));
    res.json(risks);
  } catch (error) {
    handleError(error, res);
  }
};

/** Same filters and order as the register, always the full result. */
export const exportProjectRisks = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
    if (!project) return notFound(res, 'Project');

    const { sort, order, limit: _limit, offset: _offset, ...filter } = listRisksQuerySchema.parse(req.query);
    const { risks } = await listRisks(project.id, filter, { sort, order });
    res.setHeader('Content-Disposition', 'attachment; filename="risk-register.csv"');
    res.type('text/csv').send(risksToCsv(risks));
  } catch (error) {
    handleError(error, res);
  }
};

export const getProjectRiskSummary = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
    if (!project) return notFound(res, 'Project');
    res.json(buildRiskSummary(await loadRisksForAnalysis(project.id)));
  } catch (error) {
    handleError(error, res);
  }
};

export const getProjectRiskExposure = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
    if (!project) return notFound(res, 'Project');
    res.json(rankRequirementExposure(await loadRisksForAnalysis(project.id)));
  } catch (error) {
    handleError(error, res);
  }
};

export const getRiskById = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const risk = await getRisk(req.params.riskId, req.user!.organizationId);
    if (!risk) return notFound(res, 'Risk');
    res.json(risk);
  } catch (error) {
    handleError(error, res);
  }
};

export const getRiskHistoryById = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { organizationId } = req.user!;
    const risk = await getRisk(req.params.riskId, organizationId);
    if (!risk) return notFound(res, 'Risk');
    res.json(await getRiskHistory(risk.id, organizationId));
  } catch (error) {
    handleError(error, res);
  }
};

export const updateRisk = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const result = await updateRiskById(req.user!, req.params.riskId, updateRiskSchema.parse(req.body));
    if (!result) return notFound(res, 'Risk');
    if ('violation' in result) {
      const { status, field, message } = result.violation;
      const body = status === 403 ? { error: message } : { error: 'Validation failed', details: { [field]: [message] } };
      res.status(status).json(body);
      return;
    }
    res.json(result.risk);
  } catch (error) {
    handleError(error, res);
  }
};

export const deleteRisk = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!(await deleteRiskById(req.user!, req.params.riskId))) return notFound(res, 'Risk');
    res.status(204).end();
  } catch (error) {
    handleError(error, res);
  }
};
