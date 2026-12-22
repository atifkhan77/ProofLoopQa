import type { Readable } from 'node:stream';
import { EvidenceIntegrityError, isEvidenceId, LocalEvidenceStore, parseManifest, type EvidenceStore } from '@proofloop/evidence-engine';
import type { Prisma } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { findOwnProject } from '../../utils/access';
import type { ListEvidenceQuery } from '../../validations/evidence.validation';
import { EvidenceError, notFound } from './evidence-error';
import { canDownload, downloadName, evidenceView, isInline } from './view';

const store: EvidenceStore = new LocalEvidenceStore();

const runInclude = {
  automationProject: { select: { id: true, name: true, framework: true, projectId: true } },
  projectEnvironment: { select: { id: true, name: true } },
} satisfies Prisma.AutomationExecutionInclude;

type Run = Omit<Prisma.AutomationExecutionGetPayload<{ include: typeof runInclude }>, 'logs' | 'results' | 'rootCauseAnalysis'>;

const runView = (run: Run, role: AuthUser['role']) => ({
  runId: run.runId,
  status: run.status,
  trigger: run.trigger,
  projectId: run.automationProject.projectId,
  automationProjectId: run.automationProject.id,
  projectName: run.automationProject.name,
  environmentName: run.projectEnvironment?.name || 'Default',
  passedCount: run.passedCount,
  failedCount: run.failedCount,
  skippedCount: run.skippedCount,
  rootCauseHypothesis: run.rootCauseHypothesis,
  ...evidenceView(run, role),
  createdAt: run.createdAt,
});

/** `storedCount` and `types` are written with every manifest (evidence-engine) for these filters. */
function artifactFilter(artifact: ListEvidenceQuery['artifact']): Prisma.AutomationExecutionWhereInput {
  if (!artifact) return {};
  if (artifact === 'any') return { artifacts: { path: ['storedCount'], gt: 0 } };
  return { artifacts: { path: ['types'], array_contains: [artifact] } };
}

function listFilter(projectId: string, query: ListEvidenceQuery): Prisma.AutomationExecutionWhereInput {
  const { q, status, automationProjectId, environmentId, artifact } = query;
  return {
    automationProject: { projectId },
    ...(automationProjectId ? { automationProjectId } : {}),
    ...(environmentId ? { environmentId: environmentId === 'none' ? null : environmentId } : {}),
    ...(status ? { status } : {}),
    ...(q ? { runId: { contains: q, mode: 'insensitive' } } : {}),
    ...artifactFilter(artifact),
  };
}

export async function listEvidence(user: AuthUser, projectId: string, query: ListEvidenceQuery) {
  const project = await findOwnProject(projectId, user.organizationId);
  if (!project) throw notFound('Project');
  const where = listFilter(project.id, query);
  const [total, runs] = await Promise.all([
    prisma.automationExecution.count({ where }),
    prisma.automationExecution.findMany({
      where,
      include: runInclude,
      omit: { logs: true, results: true, rootCauseAnalysis: true }, // up to ~64 KB each
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit,
      skip: query.offset,
    }),
  ]);
  return { total, items: runs.map((run) => ({ id: run.id, ...runView(run, user.role) })) };
}

/** Another organization's run answers like one that does not exist. */
async function findRun(user: AuthUser, executionId: string) {
  const run = isEvidenceId(executionId)
    ? await prisma.automationExecution.findFirst({
        where: { id: executionId, automationProject: { project: { organizationId: user.organizationId } } },
        include: runInclude,
      })
    : null;
  if (!run) throw notFound('Execution');
  return run;
}

export async function getEvidence(user: AuthUser, executionId: string) {
  const run = await findRun(user, executionId);
  return {
    executionId: run.id,
    ...runView(run, user.role),
    startTime: run.startTime,
    endTime: run.endTime,
    logs: run.logs, // the worker masks secret values before it stores the log
  };
}

export interface ArtifactDownload {
  content: Readable;
  contentType: string;
  sizeBytes: number;
  fileName: string;
  inline: boolean;
}

export async function openArtifact(user: AuthUser, executionId: string, artifactId: string): Promise<ArtifactDownload> {
  const run = await findRun(user, executionId);
  const artifact = parseManifest(run.artifacts).items.find((item) => item.id === artifactId);
  if (!artifact) throw notFound('Artifact');
  if (!canDownload(user.role, artifact.type)) {
    throw new EvidenceError(403, 'Forbidden: traces can contain request headers and session data. Ask a QA engineer, QA lead or admin.');
  }
  let content: Readable | null;
  try {
    content = await store.open(run.id, artifact);
  } catch (error) {
    if (!(error instanceof EvidenceIntegrityError)) throw error;
    console.error(`[evidence] Artifact ${artifact.id} of run ${run.id} failed its integrity check`);
    throw new EvidenceError(500, 'The stored file was changed or damaged and cannot be downloaded');
  }
  if (!content) throw new EvidenceError(404, 'The file is no longer stored');
  return {
    content,
    contentType: artifact.contentType,
    sizeBytes: artifact.sizeBytes,
    fileName: downloadName(run.runId, artifact),
    inline: isInline(artifact.type),
  };
}
