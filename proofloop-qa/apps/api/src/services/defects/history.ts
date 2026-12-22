import { Prisma } from '@proofloop/prisma';
import { prisma } from '../../db';
import { personSelect } from './defect-query';
import { DEFECT_ENTITY } from './defect.service';

export interface FieldChange {
  field: string;
  from: string | null;
  to: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const asText = (value: unknown) => (value === null || value === undefined ? null : String(value));

/** { changes: { field: { from, to } } } as a list; anything else (creation, comments) has no changes. */
export function readChanges(details: unknown): FieldChange[] {
  if (!isRecord(details) || !isRecord(details.changes)) return [];
  return Object.entries(details.changes)
    .filter((entry): entry is [string, Record<string, unknown>] => isRecord(entry[1]))
    .map(([field, change]) => ({ field, from: asText(change.from), to: asText(change.to) }));
}

/** Replaces user IDs in assignee changes by names. A user deleted since then has no name left. */
export function nameAssignees(changes: readonly FieldChange[], names: ReadonlyMap<string, string>): FieldChange[] {
  const nameOf = (id: string | null) => (id === null ? null : (names.get(id) ?? 'Deleted user'));
  return changes.map((change) =>
    change.field === 'assigneeId' ? { field: 'assignee', from: nameOf(change.from), to: nameOf(change.to) } : change,
  );
}

async function assigneeNames(changes: readonly FieldChange[], organizationId: string): Promise<Map<string, string>> {
  const ids = changes.filter((c) => c.field === 'assigneeId').flatMap((c) => [c.from, c.to]).filter((id): id is string => id !== null);
  if (ids.length === 0) return new Map();
  const users = await prisma.user.findMany({ where: { id: { in: ids }, organizationId }, ...personSelect });
  return new Map(users.map((user) => [user.id, `${user.firstName} ${user.lastName}`]));
}

/** Newest first. The caller has already checked that the defect belongs to the organization. */
export async function getDefectHistory(defectId: string, organizationId: string, page: { limit: number; offset: number }) {
  const where: Prisma.AuditLogWhereInput = { entityType: DEFECT_ENTITY, entityId: defectId };
  const [total, entries] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      include: { user: personSelect },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit,
      skip: page.offset,
    }),
  ]);
  const parsed = entries.map((entry) => ({ entry, changes: readChanges(entry.details) }));
  const names = await assigneeNames(parsed.flatMap((item) => item.changes), organizationId);
  const items = parsed.map(({ entry, changes }) => ({
    id: entry.id,
    action: entry.action,
    createdAt: entry.createdAt,
    user: entry.user,
    changes: nameAssignees(changes, names),
  }));
  return { total, items };
}
