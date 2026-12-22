import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../middlewares/auth.middleware';
import { getDashboardSummary } from '../services/dashboard/dashboard.service';
import {
  countProjectContent, createModuleFor, createProjectFor, deleteProjectFor, updateProjectFor,
} from '../services/projects/project.service';
import { findOwnProject } from '../utils/access';
import { handleError, isUniqueViolation } from '../utils/http-error';
import { createModuleSchema, createProjectSchema, updateProjectSchema } from '../validations/project.validation';

const notFound = (res: Response) => {
  res.status(404).json({ error: 'Project not found' });
};

export const createProject = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const data = createProjectSchema.parse(req.body);
    res.status(201).json(await createProjectFor(req.user!, data));
  } catch (error) {
    handleError(error, res);
  }
};

export const getProjects = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const projects = await prisma.project.findMany({
      where: { organizationId: req.user!.organizationId },
      orderBy: { createdAt: 'desc' },
    });

    res.json(projects);
  } catch (error) {
    handleError(error, res);
  }
};

export const getDashboard = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    res.json(await getDashboardSummary(req.user!));
  } catch (error) {
    handleError(error, res);
  }
};

export const getProjectById = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
    if (!project) return notFound(res);
    res.json(project);
  } catch (error) {
    handleError(error, res);
  }
};

export const patchProject = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const data = updateProjectSchema.parse(req.body);
    const project = await updateProjectFor(req.user!, req.params.projectId, data);
    if (!project) return notFound(res);
    res.json(project);
  } catch (error) {
    handleError(error, res);
  }
};

/** What DELETE /:projectId would remove. */
export const getDeletionImpact = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
    if (!project) return notFound(res);
    res.json({ name: project.name, counts: await countProjectContent(project.id) });
  } catch (error) {
    handleError(error, res);
  }
};

export const removeProject = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!(await deleteProjectFor(req.user!, req.params.projectId))) return notFound(res);
    res.status(204).end();
  } catch (error) {
    handleError(error, res);
  }
};

export const createModule = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const data = createModuleSchema.parse(req.body);
    // The project must exist AND belong to the user's organization.
    const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
    if (!project) return notFound(res);
    res.status(201).json(await createModuleFor(req.user!, project.id, data));
  } catch (error) {
    // Module has @@unique([projectId, name]) in schema.prisma.
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: 'A module with this name already exists in this project' });
      return;
    }
    handleError(error, res);
  }
};

export const getModules = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
    if (!project) return notFound(res);
    const modules = await prisma.module.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: 'desc' },
    });

    res.json(modules);
  } catch (error) {
    handleError(error, res);
  }
};

export const getProjectMembers = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
    if (!project) return notFound(res);
    const members = await prisma.user.findMany({
      where: { organizationId: req.user!.organizationId, deletedAt: null },
      select: { id: true, email: true, firstName: true, lastName: true, role: true },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });

    res.json(members);
  } catch (error) {
    handleError(error, res);
  }
};
