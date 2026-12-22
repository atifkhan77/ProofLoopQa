import { Prisma } from '@proofloop/prisma';
import { prisma } from '../../db';
import type { AuthUser } from '../../middlewares/auth.middleware';
import type { CreateRiskInput, RiskFilter, RiskSort, UpdateRiskInput } from '../../validations/risk.validation';
import { diffFields, recordAudit } from '../audit.service';
import { riskOrderBy, riskWhere } from './query';
import { calculateRiskLevel, derivedScores } from './scoring';
import type { AnalysedRisk } from './summary';
import { planRiskUpdate, type RuleViolation } from './workflow';

const ENTITY = 'Risk';
const HISTORY_LIMIT = 100;
const AUDITED_FIELDS = [
  'title',
  'description',
  'probability',
  'impact',
  'riskScore',
  'level',
  'mitigation',
  'status',
  'residualProbability',
  'residualImpact',
] as const;

const riskInclude = {
  requirement: {
    select: { reqId: true, title: true, projectId: true, module: { select: { id: true, name: true } } },
  },
} satisfies Prisma.RiskInclude;

type RiskRow = Prisma.RiskGetPayload<{ include: typeof riskInclude }>;

const ownRisk = (riskId: string, organizationId: string): Prisma.RiskWhereInput => ({
  id: riskId,
  requirement: { project: { organizationId } },
});

function toView({ requirement: { module, projectId, reqId, title }, ...risk }: RiskRow) {
  return { ...risk, ...derivedScores(risk), projectId, module, requirement: { reqId, title } };
}

export type RiskView = ReturnType<typeof toView>;

export async function createRiskFor(user: AuthUser, requirement: { id: string; projectId: string }, input: CreateRiskInput) {
  const riskScore = input.probability * input.impact;
  return prisma.$transaction(async (tx) => {
    const risk = await tx.risk.create({
      data: {
        title: input.title,
        description: input.description,
        probability: input.probability,
        impact: input.impact,
        riskScore,
        level: calculateRiskLevel(riskScore),
        mitigation: input.mitigation || null,
        requirementId: requirement.id,
      },
    });
    const { title, probability, impact, level } = risk;
    await recordAudit(
      user,
      {
        action: 'risk.created',
        entityType: ENTITY,
        entityId: risk.id,
        projectId: requirement.projectId,
        details: { title, probability, impact, riskScore, level },
      },
      tx,
    );
    return { ...risk, ...derivedScores(risk) };
  });
}

export async function listRisks(
  projectId: string,
  filter: RiskFilter,
  sort: RiskSort,
  page?: { limit: number; offset: number },
): Promise<{ risks: RiskView[]; total: number | null }> {
  const where = riskWhere(projectId, filter);
  const query = { where, include: riskInclude, orderBy: riskOrderBy(sort) };
  if (!page) return { risks: (await prisma.risk.findMany(query)).map(toView), total: null };
  const [total, rows] = await Promise.all([
    prisma.risk.count({ where }),
    prisma.risk.findMany({ ...query, take: page.limit, skip: page.offset }),
  ]);
  return { risks: rows.map(toView), total };
}

export async function getRisk(riskId: string, organizationId: string): Promise<RiskView | null> {
  const risk = await prisma.risk.findFirst({ where: ownRisk(riskId, organizationId), include: riskInclude });
  return risk && toView(risk);
}

/** Change history from the audit trail, newest first. */
export const getRiskHistory = (riskId: string, organizationId: string) =>
  prisma.auditLog.findMany({
    where: { entityType: ENTITY, entityId: riskId, organizationId },
    select: {
      id: true,
      action: true,
      details: true,
      createdAt: true,
      user: { select: { id: true, firstName: true, lastName: true } },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: HISTORY_LIMIT,
  });

/**
 * Reads a risk under a row lock. The rules compare several columns, so two concurrent edits that
 * are each valid could otherwise combine into an invalid risk.
 */
async function lockRisk(tx: Prisma.TransactionClient, riskId: string, organizationId: string): Promise<RiskRow | null> {
  await tx.$queryRaw`SELECT "id" FROM "Risk" WHERE "id" = ${riskId} FOR UPDATE`;
  return tx.risk.findFirst({ where: ownRisk(riskId, organizationId), include: riskInclude });
}

export type UpdateResult = { risk: RiskView } | { violation: RuleViolation } | null;

export const updateRiskById = (user: AuthUser, riskId: string, input: UpdateRiskInput): Promise<UpdateResult> =>
  prisma.$transaction(async (tx): Promise<UpdateResult> => {
    const before = await lockRisk(tx, riskId, user.organizationId);
    if (!before) return null;

    const plan = planRiskUpdate(before, input, user.role);
    if (!plan.ok) return { violation: plan.violation };

    const changes = diffFields<Record<string, unknown>>({ ...before }, { ...plan.data }, AUDITED_FIELDS);
    if (Object.keys(changes).length === 0) return { risk: toView(before) };

    const updated = await tx.risk.update({ where: { id: riskId }, data: plan.data, include: riskInclude });
    await recordAudit(
      user,
      {
        action: changes.status ? 'risk.status_changed' : 'risk.updated',
        entityType: ENTITY,
        entityId: riskId,
        projectId: before.requirement.projectId,
        details: { title: updated.title, changes },
      },
      tx,
    );
    return { risk: toView(updated) };
  });

export const deleteRiskById = (user: AuthUser, riskId: string): Promise<boolean> =>
  prisma.$transaction(async (tx) => {
    const risk = await lockRisk(tx, riskId, user.organizationId);
    if (!risk) return false;
    await tx.risk.delete({ where: { id: riskId } });
    const { title, description, riskScore, level, status } = risk;
    await recordAudit(
      user,
      {
        action: 'risk.deleted',
        entityType: ENTITY,
        entityId: riskId,
        projectId: risk.requirement.projectId,
        details: { title, description, riskScore, level, status, requirement: risk.requirement.reqId },
      },
      tx,
    );
    return true;
  });

/** Every risk of a project with its requirement's test cases and their latest conclusive result. */
export async function loadRisksForAnalysis(projectId: string): Promise<AnalysedRisk[]> {
  const requirements = await prisma.requirement.findMany({
    where: { projectId, risks: { some: {} } },
    select: {
      id: true,
      reqId: true,
      title: true,
      businessCriticality: true,
      module: { select: { id: true, name: true } },
      risks: true,
      testCases: {
        select: {
          id: true,
          tcId: true,
          title: true,
          // BLOCKED and SKIPPED say nothing about the behaviour under test.
          testExecutions: {
            where: { status: { in: ['PASSED', 'FAILED'] } },
            select: { status: true },
            orderBy: [{ executedAt: { sort: 'desc', nulls: 'last' } }, { updatedAt: 'desc' }],
            take: 1,
          },
        },
        orderBy: { tcId: 'asc' },
      },
    },
  });

  return requirements.flatMap(({ risks, testCases, ...rest }) => {
    const requirement = {
      ...rest,
      testCases: testCases.map(({ testExecutions, ...testCase }) => ({
        ...testCase,
        lastResult: testExecutions[0]?.status ?? null,
      })),
    };
    return risks.map((risk) => ({ ...risk, requirement }));
  });
}
