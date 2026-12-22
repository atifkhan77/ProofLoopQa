import { Prisma } from '@proofloop/prisma';
import { prisma } from '../db';
import type { AuthUser } from '../middlewares/auth.middleware';
import { REDACTED } from '../utils/redact';

export interface AuditEntry {
  /** Verb in the past tense, prefixed by the entity: "defect.updated", "user.role_changed". */
  action: string;
  entityType: string;
  entityId: string;
  projectId?: string | null;
  details?: Record<string, unknown>;
}

const SENSITIVE_KEY = /(token|secret|passw(or)?d|api[-_]?key|webhook|connectionstring|authorization)/i;

/** Copy of `details` with the values of credential-like keys masked at any depth. */
export function redactDetails(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactDetails);
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, SENSITIVE_KEY.test(key) && item !== null ? REDACTED : redactDetails(item)]),
  );
}

/** Changed fields only, as { field: { from, to } }. */
export function diffFields<T extends Record<string, unknown>>(before: T, after: T, fields: ReadonlyArray<keyof T & string>) {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const field of fields) {
    if (JSON.stringify(before[field]) !== JSON.stringify(after[field])) changes[field] = { from: before[field], to: after[field] };
  }
  return changes;
}

/**
 * Appends to the audit trail. Pass the transaction client so that the entry is written if, and
 * only if, the change itself is committed.
 */
export async function recordAudit(
  user: AuthUser,
  entry: AuditEntry,
  client: Prisma.TransactionClient = prisma,
): Promise<void> {
  await client.auditLog.create({
    data: {
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      projectId: entry.projectId ?? null,
      organizationId: user.organizationId,
      userId: user.id,
      details: entry.details ? (redactDetails(entry.details) as Prisma.InputJsonValue) : undefined,
    },
  });
}
