import { createHash } from 'node:crypto';
import type { AutomationProject, Prisma } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { isUniqueViolation } from '../../utils/http-error';
import { recordAudit } from '../audit.service';
import { generatePlaywrightScript, scriptFileName } from '../llm.service';
import { AutomationError, invalidField, notFound } from './http';
import { reviewScriptChange, type ScriptChange } from './script-review';

const scriptSelect = {
  id: true,
  fileName: true,
  code: true,
  status: true,
  source: true,
  model: true,
  testCaseId: true,
  automationProjectId: true,
  createdAt: true,
  updatedAt: true,
  testCase: { select: { tcId: true, title: true } },
} as const;

type Script = Prisma.GeneratedScriptGetPayload<{ select: typeof scriptSelect }>;

/** The audit trail stores a fingerprint of the code: it proves which version was approved. */
const describeScript = (script: Pick<Script, 'fileName' | 'code' | 'status'>) => ({
  fileName: script.fileName,
  status: script.status,
  codeSha256: createHash('sha256').update(script.code).digest('hex'),
});

const auditScript = (user: AuthUser, action: string, script: Script, projectId: string, tx: Prisma.TransactionClient) =>
  recordAudit(user, { action, entityType: 'GeneratedScript', entityId: script.id, projectId, details: describeScript(script) }, tx);

export const listScripts = (automationProjectId: string) =>
  prisma.generatedScript.findMany({ where: { automationProjectId }, select: scriptSelect, orderBy: { fileName: 'asc' } });

/** Script of the caller's organization, with the project it belongs to. */
async function requireScriptWithProject(user: AuthUser, id: string) {
  const found = await prisma.generatedScript.findFirst({
    where: { id, automationProject: { project: { organizationId: user.organizationId } } },
    select: { ...scriptSelect, automationProject: { select: { projectId: true } } },
  });
  if (!found) throw notFound('Script');
  const { automationProject, ...script } = found;
  return { script, projectId: automationProject.projectId };
}

export const requireScript = async (user: AuthUser, id: string) => (await requireScriptWithProject(user, id)).script;

/**
 * Generates (or regenerates) the Playwright spec for one test case. Regenerating replaces the code
 * and resets the script to DRAFT, so new LLM output never runs without review.
 */
export async function generateScript(user: AuthUser, automationProject: AutomationProject, testCaseId: string) {
  const { id: automationProjectId, projectId } = automationProject;
  const testCase = await prisma.testCase.findFirst({
    where: { id: testCaseId, projectId },
    include: { steps: { orderBy: { stepNumber: 'asc' } } },
  });
  if (!testCase) throw invalidField('testCaseId', 'Invalid test case for this project');

  const { warning, ...generated } = await generatePlaywrightScript(testCase);
  const data = { code: generated.code, source: generated.source, model: generated.model, status: 'DRAFT' };
  const key = { automationProjectId, testCaseId: testCase.id };
  const existing = await prisma.generatedScript.findUnique({ where: { automationProjectId_testCaseId: key }, select: { id: true } });

  const save = (fileName: string) =>
    prisma.$transaction(async (tx) => {
      const script = existing
        ? await tx.generatedScript.update({ where: { id: existing.id }, data, select: scriptSelect }) // keeps a renamed file name
        : await tx.generatedScript.create({ data: { ...data, ...key, fileName }, select: scriptSelect });
      await auditScript(user, 'script.generated', script, projectId, tx);
      return script;
    });

  const fileName = scriptFileName(testCase);
  const script = await save(fileName)
    .catch((error: unknown) => {
      if (!isUniqueViolation(error)) throw error;
      // Same slug as another test case's script: disambiguate with a test case ID suffix.
      return save(fileName.replace(/\.spec\.ts$/, `-${testCase.id.slice(0, 8)}.spec.ts`));
    })
    .catch((error: unknown) => {
      if (isUniqueViolation(error)) throw new AutomationError(409, 'A script for this test case is already being generated, please retry');
      throw error;
    });
  return { isNew: !existing, script: { ...script, warning: warning ?? null } };
}

/** `updatedAt` is the version the caller reviewed: approving must not cover code nobody has seen. */
export async function updateScript(user: AuthUser, id: string, { updatedAt, ...change }: ScriptChange & { updatedAt?: Date }): Promise<Script> {
  const { script, projectId } = await requireScriptWithProject(user, id);
  const conflict = () => new AutomationError(409, 'This script was changed by someone else. Reload it and review the new version.');
  if (updatedAt && updatedAt.getTime() !== script.updatedAt.getTime()) throw conflict();

  const { status, action } = reviewScriptChange(script, change);
  if (!action) return script;
  try {
    return await prisma.$transaction(async (tx) => {
      const { count } = await tx.generatedScript.updateMany({
        where: { id, updatedAt: script.updatedAt },
        data: { code: change.code, fileName: change.fileName, status },
      });
      if (count === 0) throw conflict();
      const updated = await tx.generatedScript.findUniqueOrThrow({ where: { id }, select: scriptSelect });
      await auditScript(user, action, updated, projectId, tx);
      return updated;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AutomationError(409, 'Another script in this automation project already uses that file name');
    throw error;
  }
}

export async function deleteScript(user: AuthUser, id: string): Promise<void> {
  const { script, projectId } = await requireScriptWithProject(user, id);
  await prisma.$transaction(async (tx) => {
    await tx.generatedScript.delete({ where: { id } });
    await auditScript(user, 'script.deleted', script, projectId, tx);
  });
}
