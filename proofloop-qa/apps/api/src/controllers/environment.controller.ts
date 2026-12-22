import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../middlewares/auth.middleware';
import {
  createEnvironmentSchema,
  createVariableSchema,
  updateEnvironmentSchema,
  updateVariableSchema,
} from '../validations/environment.validation';
import { diffFields, recordAudit } from '../services/audit.service';
import { auditableUrl, movesSecrets, toStoredValue } from '../services/api-intelligence/environment-secrets';
import { findOwnProject } from '../utils/access';
import { handleError, isUniqueViolation } from '../utils/http-error';

/** Database credentials: never returned (every role can list environments). */
const withoutDatabase = { omit: { dbConnectionString: true } } as const;

const notFound = (res: Response, entity: string) => {
  res.status(404).json({ error: `${entity} not found` });
};

function handleConflict(error: unknown, res: Response, message: string): void {
  if (isUniqueViolation(error)) {
    res.status(409).json({ error: message });
    return;
  }
  handleError(error, res);
}

const DUPLICATE_ENVIRONMENT = 'An environment with this name already exists in this project';
const DUPLICATE_VARIABLE = 'A variable with this key already exists in this environment';

export const createEnvironment = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const data = createEnvironmentSchema.parse(req.body);
    const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
    if (!project) return notFound(res, 'Project');

    const environment = await prisma.$transaction(async (tx) => {
      const created = await tx.projectEnvironment.create({
        data: { name: data.name, baseUrl: data.baseUrl || null, projectId: project.id },
        ...withoutDatabase,
      });
      await recordAudit(
        req.user!,
        { action: 'environment.created', entityType: 'ProjectEnvironment', entityId: created.id, projectId: project.id, details: { name: created.name } },
        tx,
      );
      return created;
    });
    res.status(201).json(environment);
  } catch (error) {
    handleConflict(error, res, DUPLICATE_ENVIRONMENT);
  }
};

export const getEnvironments = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
    if (!project) return notFound(res, 'Project');

    const environments = await prisma.projectEnvironment.findMany({
      where: { projectId: project.id },
      orderBy: { name: 'asc' },
      ...withoutDatabase,
    });
    res.json(environments);
  } catch (error) {
    handleError(error, res);
  }
};

/** Environment in the caller's organization, or null. */
const findOwnEnvironment = (environmentId: string, organizationId: string) =>
  prisma.projectEnvironment.findFirst({ where: { id: environmentId, project: { organizationId } }, ...withoutDatabase });

export const updateEnvironment = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const data = updateEnvironmentSchema.parse(req.body);
    const before = await findOwnEnvironment(req.params.environmentId, req.user!.organizationId);
    if (!before) return notFound(res, 'Environment');

    const baseUrl = data.baseUrl === undefined ? before.baseUrl : data.baseUrl || null;
    const secretCount = await prisma.environmentVariable.count({ where: { environmentId: before.id, isSecret: true } });
    if (movesSecrets(before.baseUrl, baseUrl, secretCount)) {
      res.status(409).json({
        error: 'Secret variables are bound to the current base URL host. Delete the secret variables before changing the host.',
      });
      return;
    }

    const environment = await prisma.$transaction(async (tx) => {
      const after = await tx.projectEnvironment.update({ where: { id: before.id }, data: { name: data.name, baseUrl }, ...withoutDatabase });
      await recordAudit(
        req.user!,
        {
          action: 'environment.updated',
          entityType: 'ProjectEnvironment',
          entityId: after.id,
          projectId: after.projectId,
          details: diffFields(
            { name: before.name, baseUrl: auditableUrl(before.baseUrl) },
            { name: after.name, baseUrl: auditableUrl(after.baseUrl) },
            ['name', 'baseUrl'],
          ),
        },
        tx,
      );
      return after;
    });
    res.json(environment);
  } catch (error) {
    handleConflict(error, res, DUPLICATE_ENVIRONMENT);
  }
};

/** Deletes its variables too; past executions stay, without the environment. */
export const deleteEnvironment = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const environment = await findOwnEnvironment(req.params.environmentId, req.user!.organizationId);
    if (!environment) return notFound(res, 'Environment');

    await prisma.$transaction(async (tx) => {
      await tx.projectEnvironment.delete({ where: { id: environment.id } });
      await recordAudit(
        req.user!,
        { action: 'environment.deleted', entityType: 'ProjectEnvironment', entityId: environment.id, projectId: environment.projectId, details: { name: environment.name } },
        tx,
      );
    });
    res.status(204).end();
  } catch (error) {
    handleError(error, res);
  }
};

// ---------- Environment variables (API-23) ----------

const MASK = '********';

/** Secret values never leave the server (not even for editors); the engine reads them directly. */
const maskSecret = <T extends { isSecret: boolean; value: string }>(v: T): T => (v.isSecret ? { ...v, value: MASK } : v);

export const addEnvironmentVariable = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const data = createVariableSchema.parse(req.body);
    const env = await findOwnEnvironment(req.params.environmentId, req.user!.organizationId);
    if (!env) return notFound(res, 'Environment');

    const variable = await prisma.$transaction(async (tx) => {
      const created = await tx.environmentVariable.create({
        data: { key: data.key, value: toStoredValue(data.value, data.isSecret), isSecret: data.isSecret, environmentId: env.id },
      });
      await recordAudit(
        req.user!,
        {
          action: 'environment_variable.created',
          entityType: 'EnvironmentVariable',
          entityId: created.id,
          projectId: env.projectId,
          details: { environment: env.name, key: created.key, isSecret: created.isSecret },
        },
        tx,
      );
      return created;
    });
    res.status(201).json(maskSecret(variable));
  } catch (error) {
    handleConflict(error, res, DUPLICATE_VARIABLE);
  }
};

export const getEnvironmentVariables = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const env = await findOwnEnvironment(req.params.environmentId, req.user!.organizationId);
    if (!env) return notFound(res, 'Environment');

    const variables = await prisma.environmentVariable.findMany({
      where: { environmentId: env.id },
      orderBy: { key: 'asc' },
    });
    res.json(variables.map(maskSecret));
  } catch (error) {
    handleError(error, res);
  }
};

const findOwnVariable = (req: AuthRequest) =>
  prisma.environmentVariable.findFirst({
    where: {
      id: req.params.variableId,
      environmentId: req.params.environmentId,
      environment: { project: { organizationId: req.user!.organizationId } },
    },
    include: { environment: { select: { name: true, projectId: true } } },
  });

export const updateEnvironmentVariable = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const data = updateVariableSchema.parse(req.body);
    const found = await findOwnVariable(req);
    if (!found) return notFound(res, 'Variable');

    const isSecret = data.isSecret ?? found.isSecret;
    if (found.isSecret && !isSecret && data.value === undefined) {
      // Keeping the value would turn a write-only secret into a readable variable.
      res.status(400).json({ error: 'Validation failed', details: { value: ['Enter a new value to make a secret variable readable'] } });
      return;
    }
    const becomesSecret = isSecret && !found.isSecret;
    const plain = data.value ?? (becomesSecret ? found.value : undefined);

    const variable = await prisma.$transaction(async (tx) => {
      const { environment, ...before } = found;
      const after = await tx.environmentVariable.update({
        where: { id: found.id },
        data: { key: data.key, isSecret, value: plain === undefined ? undefined : toStoredValue(plain, isSecret) },
      });
      await recordAudit(
        req.user!,
        {
          action: 'environment_variable.updated',
          entityType: 'EnvironmentVariable',
          entityId: after.id,
          projectId: environment.projectId,
          details: { environment: environment.name, key: after.key, valueChanged: data.value !== undefined, changes: diffFields(before, after, ['key', 'isSecret']) },
        },
        tx,
      );
      return after;
    });
    res.json(maskSecret(variable));
  } catch (error) {
    handleConflict(error, res, DUPLICATE_VARIABLE);
  }
};

export const deleteEnvironmentVariable = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const found = await findOwnVariable(req);
    if (!found) return notFound(res, 'Variable');

    await prisma.$transaction(async (tx) => {
      await tx.environmentVariable.delete({ where: { id: found.id } });
      await recordAudit(
        req.user!,
        {
          action: 'environment_variable.deleted',
          entityType: 'EnvironmentVariable',
          entityId: found.id,
          projectId: found.environment.projectId,
          details: { environment: found.environment.name, key: found.key },
        },
        tx,
      );
    });
    res.status(204).end();
  } catch (error) {
    handleError(error, res);
  }
};
