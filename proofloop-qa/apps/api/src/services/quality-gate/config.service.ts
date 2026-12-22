import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import type { UpsertQualityGateConfigInput } from '../../validations/quality-gate.validation';
import { diffFields, recordAudit } from '../audit.service';
import type { GateConfig } from './evaluate';

export const DEFAULT_CONFIG: GateConfig = {
  requireFullCoverage: false,
  requireCriticalRiskCoverage: true,
  maxActiveCriticalDefects: 0,
  maxActiveHighDefects: 2,
  minPassRate: 0,
  minRequirementCoverage: 0,
};
const FIELDS = Object.keys(DEFAULT_CONFIG) as Array<keyof GateConfig>;

/** Only the thresholds, without row metadata. */
export function thresholdsOf(config: GateConfig): GateConfig {
  const { requireFullCoverage, requireCriticalRiskCoverage, maxActiveCriticalDefects, maxActiveHighDefects, minPassRate, minRequirementCoverage } = config;
  return { requireFullCoverage, requireCriticalRiskCoverage, maxActiveCriticalDefects, maxActiveHighDefects, minPassRate, minRequirementCoverage };
}

export const getConfig = async (projectId: string) =>
  (await prisma.qualityGateConfig.findUnique({ where: { projectId } })) ?? { ...DEFAULT_CONFIG, projectId };

export const saveConfig = (user: AuthUser, projectId: string, data: UpsertQualityGateConfigInput) =>
  prisma.$transaction(async (tx) => {
    // The first save has no config row to lock; the project row keeps `before` true for the audit entry.
    await tx.$queryRaw`SELECT 1 FROM "Project" WHERE "id" = ${projectId} FOR NO KEY UPDATE`;
    const before = (await tx.qualityGateConfig.findUnique({ where: { projectId } })) ?? DEFAULT_CONFIG;
    const saved = await tx.qualityGateConfig.upsert({ where: { projectId }, create: { projectId, ...data }, update: data });
    const changes = diffFields({ ...thresholdsOf(before) }, { ...thresholdsOf(saved) }, FIELDS);
    if (Object.keys(changes).length > 0) {
      await recordAudit(
        user,
        { action: 'quality_gate.config_updated', entityType: 'QualityGateConfig', entityId: saved.id, projectId, details: { changes } },
        tx,
      );
    }
    return saved;
  });
