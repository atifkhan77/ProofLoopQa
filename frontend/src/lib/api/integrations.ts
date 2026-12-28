import { api } from '../api-client';
import type { DefectStatus } from './defects';

export type IntegrationKind = 'slack' | 'jira';

export interface Integration {
  id: string;
  type: 'JIRA' | 'SLACK';
  name?: string | null;
  enabled: boolean;
  /** Masked for roles that may not manage integrations, and when it can no longer be decrypted. */
  webhookUrl?: string | null;
  hasWebhookUrl?: boolean;
  channel?: string | null;
  jiraHost?: string | null;
  jiraEmail?: string | null;
  jiraApiToken?: string | null;
  hasJiraApiToken?: boolean;
  jiraProjectKey?: string | null;
  jiraIssueType?: string | null;
  projectId: string;
  createdAt: string;
  updatedAt: string;
}

/** A blank secret keeps the stored one, in saves and in connection tests. */
export interface SlackPayload {
  enabled: boolean;
  webhookUrl: string;
  channel?: string | null;
}

export interface JiraConnection {
  jiraHost: string;
  jiraEmail: string;
  jiraApiToken: string;
  jiraProjectKey: string;
}

export interface JiraPayload extends JiraConnection {
  enabled: boolean;
  jiraIssueType?: string;
}

export interface SyncDefect {
  id: string;
  bugId: string;
  title: string;
  status: DefectStatus;
  jiraTicketId: string | null;
  jiraStatus: string | null;
  jiraSyncedAt: string | null;
  jiraUrl: string | null;
}

export type SyncOutcome = 'in_sync' | 'unmapped' | 'local_newer' | 'different' | 'applied' | 'failed';

export interface SyncResult {
  defectId: string;
  bugId: string;
  jiraTicketId: string | null;
  outcome: SyncOutcome;
  previousStatus: DefectStatus;
  status: DefectStatus;
  jiraStatus: string | null;
  error?: string;
}

export interface ProjectSyncBatch {
  results: SyncResult[];
  /** Set when the batch ended early, e.g. because Jira refused the credentials. */
  stoppedReason: string | null;
  nextCursor: string | null;
}

/** `outcome` and the statuses are present when a linked issue was read, not when one was created. */
export type DefectSyncResponse = { success: boolean; jiraTicketId: string; created: boolean } & Partial<Omit<SyncResult, 'jiraTicketId'>>;

const base = (projectId: string) => `/projects/${encodeURIComponent(projectId)}/integrations`;

export const getProjectIntegrations = async (projectId: string): Promise<Integration[]> => {
  const res = await api.get<Integration[]>(base(projectId));
  return res.data;
};

export const upsertSlackIntegration = async (projectId: string, data: SlackPayload): Promise<Integration> => {
  const res = await api.put<Integration>(`${base(projectId)}/slack`, data);
  return res.data;
};

export const upsertJiraIntegration = async (projectId: string, data: JiraPayload): Promise<Integration> => {
  const res = await api.put<Integration>(`${base(projectId)}/jira`, data);
  return res.data;
};

export const setIntegrationEnabled = async (projectId: string, kind: IntegrationKind, enabled: boolean): Promise<Integration> => {
  const res = await api.patch<Integration>(`${base(projectId)}/${kind}`, { enabled });
  return res.data;
};

export const deleteIntegration = async (projectId: string, kind: IntegrationKind): Promise<void> => {
  await api.delete(`${base(projectId)}/${kind}`);
};

export const testSlackIntegration = async (projectId: string, data: { webhookUrl: string }): Promise<{ message: string }> => {
  const res = await api.post<{ message: string }>(`${base(projectId)}/slack/test`, data);
  return res.data;
};

export const testJiraIntegration = async (projectId: string, data: JiraConnection): Promise<{ message: string }> => {
  const res = await api.post<{ message: string }>(`${base(projectId)}/jira/test`, data);
  return res.data;
};

export const getSyncDefects = async (
  projectId: string,
  query: { linked: boolean; limit: number; offset: number },
): Promise<{ items: SyncDefect[]; total: number }> => {
  const res = await api.get<SyncDefect[]>(`${base(projectId)}/jira/defects`, { params: query });
  return { items: res.data, total: Number(res.headers['x-total-count'] ?? res.data.length) };
};

export const syncDefectToJira = async (projectId: string, defectId: string, applyStatus = false): Promise<DefectSyncResponse> => {
  const res = await api.post<DefectSyncResponse>(
    `/projects/${encodeURIComponent(projectId)}/defects/${encodeURIComponent(defectId)}/jira-sync`,
    { applyStatus },
  );
  return res.data;
};

export const syncProjectFromJira = async (
  projectId: string,
  options: { applyStatus: boolean; cursor?: string },
): Promise<ProjectSyncBatch> => {
  const res = await api.post<ProjectSyncBatch>(`${base(projectId)}/jira/sync`, options);
  return res.data;
};
