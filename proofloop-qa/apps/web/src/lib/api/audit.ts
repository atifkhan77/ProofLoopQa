import { api } from '../api-client';

export interface AuditLogEntry {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  projectId: string | null;
  details: unknown;
  createdAt: string;
  user: { id: string; firstName: string; lastName: string; email: string };
}

export interface AuditLogQuery {
  entityType?: string;
  userId?: string;
  projectId?: string;
  /** ISO instants: `from` is included, `to` is not. */
  from?: string;
  to?: string;
  limit: number;
  offset: number;
}

export const getAuditLogs = async (params: AuditLogQuery): Promise<{ entries: AuditLogEntry[]; total: number }> => {
  const res = await api.get<AuditLogEntry[]>('/organization/audit-logs', { params });
  return { entries: res.data, total: Number(res.headers['x-total-count']) };
};

export const getAuditEntityTypes = async (): Promise<string[]> => {
  const res = await api.get<string[]>('/organization/audit-logs/entity-types');
  return res.data;
};
