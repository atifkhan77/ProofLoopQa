import { api } from '../api-client';
import type { Module } from './projects';
import type { RiskLevel } from './risks';

export type RequirementStatus = 'DRAFT' | 'IN_REVIEW' | 'APPROVED';
export type RequirementPriority = 'HIGH' | 'MEDIUM' | 'LOW';
export type BusinessCriticality = 'CRITICAL' | 'HIGH' | 'MODERATE' | 'LOW';

export interface Requirement {
  id: string;
  reqId: string;
  title: string;
  description: string;
  priority: RequirementPriority;
  businessCriticality: BusinessCriticality;
  status: RequirementStatus;
  moduleId: string;
  projectId: string;
  createdAt: string;
  module?: { id: string; name: string };
  _count?: {
    testCases: number;
    risks: number;
  };
}

export interface AcceptanceCriterion {
  id: string;
  description: string;
}

export interface RequirementDetail extends Requirement {
  module: { id: string; name: string };
  acceptanceCriteria: AcceptanceCriterion[];
  risks: { id: string; title: string; level: RiskLevel; riskScore: number }[];
  testCases: { id: string; tcId: string; title: string }[];
}

/** Criteria without an id are new. */
export type CriterionInput = Partial<Pick<AcceptanceCriterion, 'id'>> & Pick<AcceptanceCriterion, 'description'>;

export interface CreateRequirementData {
  reqId: string;
  title: string;
  description: string;
  priority: RequirementPriority;
  businessCriticality: BusinessCriticality;
  acceptanceCriteria?: CriterionInput[];
}

export type UpdateRequirementData = Partial<Omit<CreateRequirementData, 'reqId'>>;

export interface RequirementSummary {
  id: string;
  reqId: string;
  title: string;
}

export interface RequirementFilters {
  q?: string;
  status?: RequirementStatus | '';
  priority?: RequirementPriority | '';
  moduleId?: string;
}

export interface RequirementPage {
  rows: Requirement[];
  total: number;
}

export type FindingSeverity = 'HIGH' | 'MEDIUM' | 'LOW';

export interface QualityFinding {
  ruleId: string;
  ruleName: string;
  severity: FindingSeverity;
  field: 'title' | 'description' | 'acceptanceCriteria';
  excerpt: string | null;
  message: string;
  suggestion: string;
}

export interface RequirementQuality {
  score: number;
  findings: QualityFinding[];
  deductions: { ruleId: string; ruleName: string; findings: number; points: number }[];
}

export interface ProjectQuality {
  /** null when the project has no requirements. */
  averageScore: number | null;
  analysedCount: number;
  byRule: { ruleId: string; ruleName: string; severity: FindingSeverity; requirements: number }[];
  rules: { id: string; name: string; severity: FindingSeverity; weight: number; maxDeduction: number; suggestion: string }[];
  requirements: { id: string; reqId: string; title: string; score: number; findingCount: number }[];
}

const projectUrl = (projectId: string) => `/projects/${encodeURIComponent(projectId)}`;
const requirementUrl = (id: string) => `/requirements/${encodeURIComponent(id)}`;
const moduleUrl = (moduleId: string) => `/modules/${encodeURIComponent(moduleId)}`;

/** Flat list of all requirements in a project, sorted by reqId. */
export const getProjectRequirements = async (projectId: string): Promise<RequirementSummary[]> => {
  const response = await api.get<RequirementSummary[]>(`${projectUrl(projectId)}/requirements`);
  return response.data;
};

async function getPage(url: string, filters: RequirementFilters, limit: number, offset: number): Promise<RequirementPage> {
  const active = Object.fromEntries(Object.entries(filters).filter(([, value]) => value));
  const response = await api.get<Requirement[]>(url, { params: { ...active, limit, offset } });
  return { rows: response.data, total: Number(response.headers['x-total-count'] ?? response.data.length) };
}

export const getProjectRequirementPage = (projectId: string, filters: RequirementFilters, limit: number, offset: number) =>
  getPage(`${projectUrl(projectId)}/requirements`, filters, limit, offset);

export const getModuleRequirementPage = (moduleId: string, filters: Omit<RequirementFilters, 'moduleId'>, limit: number, offset: number) =>
  getPage(`${moduleUrl(moduleId)}/requirements`, filters, limit, offset);

export const getRequirement = async (id: string): Promise<RequirementDetail> => {
  const response = await api.get<RequirementDetail>(requirementUrl(id));
  return response.data;
};

export const createRequirement = async (moduleId: string, data: CreateRequirementData): Promise<Requirement> => {
  const response = await api.post<Requirement>(`${moduleUrl(moduleId)}/requirements`, data);
  return response.data;
};

export const updateRequirement = async (id: string, data: UpdateRequirementData): Promise<RequirementDetail> => {
  const response = await api.patch<RequirementDetail>(requirementUrl(id), data);
  return response.data;
};

export const updateRequirementStatus = async (id: string, status: RequirementStatus): Promise<RequirementDetail> => {
  const response = await api.patch<RequirementDetail>(`${requirementUrl(id)}/status`, { status });
  return response.data;
};

export const deleteRequirement = async (id: string): Promise<void> => {
  await api.delete(requirementUrl(id));
};

const criterionUrl = (requirementId: string, criterionId: string) =>
  `${requirementUrl(requirementId)}/acceptance-criteria/${encodeURIComponent(criterionId)}`;

export const addAcceptanceCriterion = async (requirementId: string, description: string): Promise<AcceptanceCriterion> => {
  const response = await api.post<AcceptanceCriterion>(`${requirementUrl(requirementId)}/acceptance-criteria`, { description });
  return response.data;
};

export const updateAcceptanceCriterion = async (requirementId: string, criterionId: string, description: string): Promise<AcceptanceCriterion> => {
  const response = await api.patch<AcceptanceCriterion>(criterionUrl(requirementId, criterionId), { description });
  return response.data;
};

export const deleteAcceptanceCriterion = async (requirementId: string, criterionId: string): Promise<void> => {
  await api.delete(criterionUrl(requirementId, criterionId));
};

export const getRequirementQuality = async (id: string): Promise<RequirementQuality> => {
  const response = await api.get<RequirementQuality>(`${requirementUrl(id)}/quality`);
  return response.data;
};

export const getProjectQuality = async (projectId: string): Promise<ProjectQuality> => {
  const response = await api.get<ProjectQuality>(`${projectUrl(projectId)}/requirements/quality`);
  return response.data;
};

export const updateModule = async (moduleId: string, data: { name?: string; description?: string }): Promise<Module> => {
  const response = await api.patch<Module>(moduleUrl(moduleId), data);
  return response.data;
};

/** Answers 409 while the module holds requirements, unless `force` is set. */
export const deleteModule = async (moduleId: string, force: boolean): Promise<void> => {
  await api.delete(moduleUrl(moduleId), { params: { force } });
};
