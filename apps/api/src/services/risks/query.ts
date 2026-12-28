import type { Prisma } from '@proofloop/prisma';
import type { RiskFilter, RiskSort } from '../../validations/risk.validation';

/** Prisma passes LIKE wildcards through, so a search for "100%" would otherwise match "100". */
const escapeLike = (text: string) => text.replace(/[\\%_]/g, '\\$&');

export function riskWhere(projectId: string, filter: RiskFilter): Prisma.RiskWhereInput {
  const contains = filter.q ? { contains: escapeLike(filter.q), mode: 'insensitive' as const } : undefined;
  return {
    requirement: { projectId, moduleId: filter.moduleId },
    requirementId: filter.requirementId,
    level: filter.level && { in: filter.level },
    status: filter.status && { in: filter.status },
    probability: filter.probability,
    impact: filter.impact,
    OR: contains && [
      { title: contains },
      { description: contains },
      { mitigation: contains },
      { requirement: { reqId: contains } },
      { requirement: { title: contains } },
    ],
  };
}

/** Default: highest score first, then newest. The ID makes paging stable for equal rows. */
export function riskOrderBy({ sort, order }: RiskSort): Prisma.RiskOrderByWithRelationInput[] {
  const newestFirst: Prisma.RiskOrderByWithRelationInput[] = [{ createdAt: 'desc' }, { id: 'desc' }];
  switch (sort) {
    case 'createdAt':
      return [{ createdAt: order }, { id: order }];
    case 'requirement':
      return [{ requirement: { reqId: order } }, { riskScore: 'desc' }, ...newestFirst];
    case 'title':
    case 'status':
    case 'updatedAt':
      return [{ [sort]: order }, { riskScore: 'desc' }, ...newestFirst];
    default:
      return [{ riskScore: order }, ...newestFirst];
  }
}
