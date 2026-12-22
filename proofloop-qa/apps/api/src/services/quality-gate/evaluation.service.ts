import { Prisma } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import { recordAudit } from '../audit.service';
import { compareEvaluations } from './comparison';
import { getConfig, thresholdsOf } from './config.service';
import { evaluateGate, type GateConfig, type GateResult } from './evaluate';
import { loadGateSnapshot } from './snapshot';

export async function evaluateProject(projectId: string) {
  const [config, snapshot] = await Promise.all([getConfig(projectId), loadGateSnapshot(projectId)]);
  // Clients have always received row metadata here, also for a project that never saved a config.
  const now = new Date();
  return { ...evaluateGate(snapshot, thresholdsOf(config)), config: { id: 'default', createdAt: now, updatedAt: now, ...config } };
}

const include = { evaluatedBy: { select: { id: true, firstName: true, lastName: true } } } as const;
type EvaluationRow = Prisma.QualityGateEvaluationGetPayload<{ include: typeof include }>;

/** Shape of the `metrics` column. The model has no column for warnings, so they are stored inside. */
type StoredMetrics = GateResult['metrics'] & { warnings: string[] };

/** The JSON columns are written only by saveEvaluation, which makes these casts safe. */
function toView(row: EvaluationRow) {
  const { warnings, ...metrics } = row.metrics as unknown as StoredMetrics;
  return {
    id: row.id,
    projectId: row.projectId,
    releaseName: row.releaseName,
    status: row.status as GateResult['status'],
    blockingReasons: row.blockingReasons as string[],
    warnings,
    metrics,
    config: row.config as unknown as GateConfig,
    evaluatedBy: row.evaluatedBy,
    createdAt: row.createdAt,
  };
}

const newestFirst = [{ createdAt: 'desc' }, { id: 'desc' }] satisfies Prisma.QualityGateEvaluationOrderByWithRelationInput[];

async function withComparison(row: EvaluationRow) {
  const { projectId, createdAt, id } = row;
  const previous = await prisma.qualityGateEvaluation.findFirst({
    where: { projectId, OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: id } }] },
    orderBy: newestFirst,
    include,
  });
  const current = toView(row);
  return { ...current, comparison: previous && compareEvaluations(current, toView(previous)) };
}

/** Evaluates now and keeps the result. Records are never updated or deleted by the application. */
export async function saveEvaluation(user: AuthUser, projectId: string, releaseName: string | null) {
  const result = await evaluateProject(projectId);
  const metrics: StoredMetrics = { ...result.metrics, warnings: result.warnings };
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.qualityGateEvaluation.create({
      data: {
        projectId,
        releaseName,
        status: result.status,
        blockingReasons: result.blockingReasons,
        metrics: metrics as unknown as Prisma.InputJsonObject,
        config: thresholdsOf(result.config) as unknown as Prisma.InputJsonObject,
        evaluatedById: user.id,
      },
      include,
    });
    const details = { releaseName, status: result.status, failedCriteria: result.metrics.failedCriteria };
    await recordAudit(
      user,
      { action: 'quality_gate.evaluated', entityType: 'QualityGateEvaluation', entityId: created.id, projectId, details },
      tx,
    );
    return created;
  });
  return withComparison(row);
}

export async function listEvaluations(projectId: string, page: { limit: number; offset: number }) {
  const where = { projectId };
  const [total, rows] = await Promise.all([
    prisma.qualityGateEvaluation.count({ where }),
    prisma.qualityGateEvaluation.findMany({ where, include, orderBy: newestFirst, take: page.limit, skip: page.offset }),
  ]);
  return { total, items: rows.map(toView) };
}

export async function getEvaluation(projectId: string, evaluationId: string) {
  const row = await prisma.qualityGateEvaluation.findFirst({ where: { id: evaluationId, projectId }, include });
  return row && withComparison(row);
}
