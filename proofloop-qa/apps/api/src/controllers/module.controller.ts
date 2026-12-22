import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../middlewares/auth.middleware';
import { deleteModule, updateModule } from '../services/requirements/module.service';
import { findOwnModule } from '../services/requirements/requirement.service';
import { deleteModuleQuerySchema, updateModuleSchema } from '../validations/requirement.validation';
import { handleError, isUniqueViolation } from '../utils/http-error';

export const getModuleById = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { moduleId } = req.params;

    const module = await prisma.module.findFirst({
      where: {
        id: moduleId,
        project: { organizationId: req.user!.organizationId },
      },
      // Only what the breadcrumb needs from the parent project.
      include: { project: { select: { id: true, name: true } } },
    });

    if (!module) {
      res.status(404).json({ error: 'Module not found' });
      return;
    }

    res.json(module);
  } catch (error) {
    handleError(error, res);
  }
};

export const patchModule = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const data = updateModuleSchema.parse(req.body);
    const module = await findOwnModule(req.params.moduleId, req.user!.organizationId);
    if (!module) {
      res.status(404).json({ error: 'Module not found' });
      return;
    }
    res.json(await updateModule(req.user!, module, data));
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: 'A module with this name already exists in this project' });
      return;
    }
    handleError(error, res);
  }
};

export const removeModule = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { force } = deleteModuleQuerySchema.parse(req.query);
    const module = await findOwnModule(req.params.moduleId, req.user!.organizationId);
    if (!module) {
      res.status(404).json({ error: 'Module not found' });
      return;
    }
    const { blockedBy } = await deleteModule(req.user!, module, force === 'true');
    if (blockedBy > 0) {
      res.status(409).json({ error: `This module still holds ${blockedBy} requirement(s)`, requirementCount: blockedBy });
      return;
    }
    res.status(204).end();
  } catch (error) {
    handleError(error, res);
  }
};
