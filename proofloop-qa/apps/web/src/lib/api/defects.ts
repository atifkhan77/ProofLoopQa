import type { AxiosResponse } from 'axios';
import { api } from '../api-client';

// Mirrors apps/api/src/validations/defect.validation.ts and defect.controller.ts.

export const DEFECT_SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;
export const DEFECT_STATUSES = ['OPEN', 'IN_PROGRESS', 'IN_REVIEW', 'CLOSED'] as const;
export type DefectSeverity = (typeof DEFECT_SEVERITIES)[number];
export type DefectStatus = (typeof DEFECT_STATUSES)[number];

export interface DefectUser {
  id: string;
  firstName: string;
  lastName: string;
}

export interface Defect {
  id: string;
  bugId: string;
  title: string;
  description: string;
  stepsToReproduce: string | null;
  severity: DefectSeverity;
  status: DefectStatus;
  projectId: string;
  testCaseId: string | null;
  testCase?: { id: string; tcId: string; title: string } | null; // detail endpoint only
  reporterId: string;
  reporter: DefectUser;
  assigneeId: string | null;
  assignee?: DefectUser | null;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  jiraTicketId?: string | null;
  /** Statuses the workflow allows next, besides the current one. */
  allowedTransitions: DefectStatus[];
}

export interface CreateDefectPayload {
  /** Omitted: the server assigns the next BUG-nnn. */
  bugId?: string;
  title: string;
  description: string;
  stepsToReproduce?: string;
  severity: DefectSeverity;
  status?: DefectStatus;
  testCaseId?: string;
  testExecutionId?: string;
  jiraTicketId?: string;
  assigneeId?: string;
}

/** PATCH body. Bug ID, test case and reporter cannot be changed. '' clears steps / unassigns. */
export interface UpdateDefectPayload {
  title?: string;
  description?: string;
  stepsToReproduce?: string;
  severity?: DefectSeverity;
  status?: DefectStatus;
  assigneeId?: string;
  /** The version the edit is based on. A newer one on the server answers 409. */
  updatedAt?: string;
}

const enc = encodeURIComponent;

export const getProjectDefects = async (projectId: string): Promise<Defect[]> => {
  const response = await api.get<Defect[]>(`/projects/${enc(projectId)}/defects`);
  return response.data;
};

export interface DefectPage {
  items: Defect[];
  total: number;
}

export const AGE_BUCKETS = ['0-7', '8-30', '31-90', '91+'] as const;
export type AgeBucket = (typeof AGE_BUCKETS)[number];
export type DefectSort = 'createdAt' | 'updatedAt' | 'title' | 'severity' | 'status';

/** Lists are comma separated; 'none' selects defects without an assignee / test case. */
export interface DefectFilters {
  q?: string;
  status?: string;
  severity?: string;
  assigneeId?: string;
  reporterId?: string;
  testCaseId?: string;
  age?: string;
}

export interface DefectPageParams extends DefectFilters {
  limit: number;
  offset: number;
  sort?: DefectSort;
  order?: 'asc' | 'desc';
}

const totalOf = (response: AxiosResponse<unknown[]>) => Number(response.headers['x-total-count'] ?? response.data.length);

/** One page, newest first unless `sort` says otherwise. */
export const getProjectDefectsPage = async (projectId: string, params: DefectPageParams): Promise<DefectPage> => {
  const response = await api.get<Defect[]>(`/projects/${enc(projectId)}/defects`, { params });
  return { items: response.data, total: totalOf(response) };
};

export const getDefect = async (defectId: string): Promise<Defect> => {
  const response = await api.get<Defect>(`/defects/${enc(defectId)}`);
  return response.data;
};

export const createDefect = async (projectId: string, data: CreateDefectPayload): Promise<Defect> => {
  const response = await api.post<Defect>(`/projects/${enc(projectId)}/defects`, data);
  return response.data;
};

export const updateDefect = async (defectId: string, data: UpdateDefectPayload): Promise<Defect> => {
  const response = await api.patch<Defect>(`/defects/${enc(defectId)}`, data);
  return response.data;
};

export const deleteDefect = async (defectId: string): Promise<void> => {
  await api.delete(`/defects/${enc(defectId)}`);
};

export const exportDefects = async (projectId: string, filters: DefectFilters): Promise<Blob> => {
  const response = await api.get<Blob>(`/projects/${enc(projectId)}/defects/export`, { params: filters, responseType: 'blob' });
  return response.data;
};

export interface SimilarDefect {
  id: string;
  bugId: string;
  title: string;
  severity: DefectSeverity;
  status: DefectStatus;
  /** 0..1 */
  score: number;
}

export const getSimilarDefects = async (
  projectId: string,
  draft: { title: string; description?: string },
  signal?: AbortSignal,
): Promise<SimilarDefect[]> => {
  const response = await api.post<SimilarDefect[]>(`/projects/${enc(projectId)}/defects/similar`, draft, { signal });
  return response.data;
};

export interface DefectTrends {
  from: string;
  weeks: number;
  weekly: { weekStart: string; opened: number; closed: number }[];
  activeCount: number;
  openBySeverity: { severity: DefectSeverity; count: number }[];
  ageing: { bucket: AgeBucket; count: number }[];
  resolvedCount: number;
  /** null when no defect was closed in the window. */
  meanHoursToResolve: number | null;
  closedWithoutDate: number;
  reopenCount: number;
  reopenedDefects: number;
}

export const getDefectTrends = async (projectId: string, weeks: number): Promise<DefectTrends> => {
  const response = await api.get<DefectTrends>(`/projects/${enc(projectId)}/defects/trends`, { params: { weeks } });
  return response.data;
};

export interface DefectComment {
  id: string;
  body: string;
  authorId: string | null;
  author: DefectUser | null;
  createdAt: string;
  updatedAt: string;
}

export interface DefectHistoryEntry {
  id: string;
  action: string;
  createdAt: string;
  user: DefectUser;
  changes: { field: string; from: string | null; to: string | null }[];
}

export interface ItemPage<T> {
  items: T[];
  total: number;
}

const getItems = async <T>(url: string, limit: number, offset: number): Promise<ItemPage<T>> => {
  const response = await api.get<T[]>(url, { params: { limit, offset } });
  return { items: response.data, total: totalOf(response) };
};

const commentsUrl = (defectId: string) => `/defects/${enc(defectId)}/comments`;

/** Oldest first. */
export const getDefectComments = (defectId: string, limit: number, offset: number) =>
  getItems<DefectComment>(commentsUrl(defectId), limit, offset);

/** Newest first. */
export const getDefectHistory = (defectId: string, limit: number, offset: number) =>
  getItems<DefectHistoryEntry>(`/defects/${enc(defectId)}/history`, limit, offset);

export const addDefectComment = async (defectId: string, body: string): Promise<DefectComment> => {
  const response = await api.post<DefectComment>(commentsUrl(defectId), { body });
  return response.data;
};

export const editDefectComment = async (defectId: string, commentId: string, body: string): Promise<DefectComment> => {
  const response = await api.patch<DefectComment>(`${commentsUrl(defectId)}/${enc(commentId)}`, { body });
  return response.data;
};

export const deleteDefectComment = async (defectId: string, commentId: string): Promise<void> => {
  await api.delete(`${commentsUrl(defectId)}/${enc(commentId)}`);
};
