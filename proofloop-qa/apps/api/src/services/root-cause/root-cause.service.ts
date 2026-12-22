import type { Prisma } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { recordAudit } from '../audit.service';
import { analyseDefect, analyseRun, type AnalysisDraft } from './analysis';
import { notFound, RootCauseError } from './http';
import { refineWithAi } from './refinement';
import { cleanLog } from './run-failures';
import { analysisSchema, type RootCauseAnalysis } from './types';

/** API tokens of these roles may generate as well; everybody else only reads stored results. */
const GENERATOR_ROLES: readonly string[] = ['ADMIN', 'QA_LEAD', 'QA_ENGINEER'];

export interface AnalysisResponse {
  hypothesis: string;
  /** null: stored by an older version that kept only the text. */
  analysis: RootCauseAnalysis | null;
  cached: boolean;
  warning: string | null;
}

interface Stored {
  rootCauseHypothesis: string | null;
  rootCauseAnalysis: Prisma.JsonValue;
}

function readStored({ rootCauseHypothesis, rootCauseAnalysis }: Stored): AnalysisResponse | null {
  if (!rootCauseHypothesis) return null;
  const parsed = analysisSchema.safeParse(rootCauseAnalysis);
  return { hypothesis: rootCauseHypothesis, analysis: parsed.success ? parsed.data : null, cached: true, warning: null };
}

const toColumns = (analysis: RootCauseAnalysis) => ({
  rootCauseHypothesis: analysis.hypothesis,
  rootCauseAnalysis: analysis as unknown as Prisma.InputJsonValue,
});

const auditDetails = ({ category, confidence, source, model }: RootCauseAnalysis) => ({ category, confidence, source, model });

async function finish(draft: AnalysisDraft, useAi: boolean, subject: string, log: string) {
  return useAi ? refineWithAi(draft, subject, log) : { analysis: draft.analysis, warning: null };
}

function assertMayGenerate(user: AuthUser): void {
  if (!GENERATOR_ROLES.includes(user.role)) {
    throw new RootCauseError(403, 'Forbidden: Insufficient permissions to generate an analysis');
  }
}

// ---------- Defects ----------

async function requireDefect(user: AuthUser, id: string) {
  const defect = await prisma.defect.findFirst({
    where: { id, project: { organizationId: user.organizationId } },
    include: { testExecution: { select: { notes: true } } },
  });
  if (!defect) throw notFound('Defect');
  return defect;
}
type DefectRow = Awaited<ReturnType<typeof requireDefect>>;

/** updatedAt stays as it is: it is the edit precondition of open forms, and an analysis is no edit. */
const storeDefectAnalysis = (user: AuthUser, id: string, analysis: RootCauseAnalysis) =>
  prisma.$transaction(async (tx) => {
    // Locked and read again: the defect may have been edited while the analysis ran.
    await tx.$queryRaw`SELECT 1 FROM "Defect" WHERE "id" = ${id} FOR UPDATE`;
    const defect = await tx.defect.findUnique({ where: { id }, select: { updatedAt: true, projectId: true } });
    if (!defect) throw notFound('Defect');
    await tx.defect.update({ where: { id }, data: { ...toColumns(analysis), updatedAt: defect.updatedAt } });
    const entry = { action: 'defect.root_cause_analysed', entityType: 'Defect', entityId: id, projectId: defect.projectId };
    await recordAudit(user, { ...entry, details: auditDetails(analysis) }, tx);
  });

async function generateForDefect(user: AuthUser, defect: DefectRow, useAi: boolean) {
  const draft = analyseDefect({ ...defect, executionNotes: defect.testExecution?.notes ?? null });
  const { analysis, warning } = await finish(draft, useAi, defect.title, '');
  await storeDefectAnalysis(user, defect.id, analysis);
  return { defectId: defect.id, bugId: defect.bugId, hypothesis: analysis.hypothesis, analysis, cached: false, warning };
}

export async function analyseDefectById(user: AuthUser, id: string, useAi: boolean) {
  return generateForDefect(user, await requireDefect(user, id), useAi);
}

/**
 * Stored analysis. The first read by a writer creates it with the fixed rules (existing API contract);
 * a GET never calls the AI and never replaces a stored result.
 */
export async function readDefectAnalysis(user: AuthUser, id: string) {
  const defect = await requireDefect(user, id);
  const stored = readStored(defect);
  if (stored) return { defectId: defect.id, bugId: defect.bugId, ...stored };
  assertMayGenerate(user);
  return generateForDefect(user, defect, false);
}

// ---------- Automation runs ----------

const RUN_STATE: Record<string, string> = {
  PASSED: 'passed, so there is no failure to analyse',
  PENDING: 'has not started yet',
  RUNNING: 'is still running',
  CANCELLED: 'was cancelled before it finished',
};

/** Finished, failed run of the caller's organization. Every other state answers 409 with the reason. */
async function requireFailedRun(user: AuthUser, id: string) {
  const run = await prisma.automationExecution.findFirst({
    where: { id, automationProject: { project: { organizationId: user.organizationId } } },
    include: { automationProject: { select: { projectId: true, name: true } } },
  });
  if (!run) throw notFound('Execution');
  if (run.status !== 'FAILED') throw new RootCauseError(409, `${run.runId} ${RUN_STATE[run.status] ?? 'has not failed'}`);
  return run;
}
type RunRow = Awaited<ReturnType<typeof requireFailedRun>>;

const storeRunAnalysis = (user: AuthUser, run: RunRow, analysis: RootCauseAnalysis) =>
  prisma.$transaction(async (tx) => {
    const { count } = await tx.automationExecution.updateMany({
      where: { id: run.id, status: 'FAILED' },
      data: { ...toColumns(analysis), updatedAt: run.updatedAt },
    });
    if (count === 0) throw notFound('Execution'); // deleted meanwhile
    const entry = { action: 'automation_run.root_cause_analysed', entityType: 'AutomationExecution', entityId: run.id };
    await recordAudit(user, { ...entry, projectId: run.automationProject.projectId, details: { runId: run.runId, ...auditDetails(analysis) } }, tx);
  });

async function generateForRun(user: AuthUser, run: RunRow, useAi: boolean) {
  const subject = `Automation run ${run.runId} of ${run.automationProject.name}`;
  const { analysis, warning } = await finish(analyseRun(run), useAi, subject, cleanLog(run.logs));
  await storeRunAnalysis(user, run, analysis);
  return { executionId: run.id, runId: run.runId, status: run.status, hypothesis: analysis.hypothesis, analysis, cached: false, warning };
}

export async function analyseRunById(user: AuthUser, id: string, useAi: boolean) {
  return generateForRun(user, await requireFailedRun(user, id), useAi);
}

/** Same contract as readDefectAnalysis. */
export async function readRunAnalysis(user: AuthUser, id: string) {
  const run = await requireFailedRun(user, id);
  const stored = readStored(run);
  if (stored) return { executionId: run.id, runId: run.runId, status: run.status, ...stored };
  assertMayGenerate(user);
  return generateForRun(user, run, false);
}
