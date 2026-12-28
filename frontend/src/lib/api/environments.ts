import { api } from '../api-client';

// Mirrors apps/api/src/controllers/environment.controller.ts.

export interface Environment {
  id: string;
  name: string;
  baseUrl: string | null;
}

export interface EnvironmentInput {
  name: string;
  /** '' = no base URL. */
  baseUrl?: string;
}

export interface EnvironmentVariable {
  id: string;
  key: string;
  /** '********' for secrets: the API never returns their value. */
  value: string;
  isSecret: boolean;
  environmentId: string;
  createdAt: string;
}

export interface VariableInput {
  key: string;
  value: string;
  isSecret?: boolean;
}

const enc = encodeURIComponent;
const environmentPath = (id: string) => `/environments/${enc(id)}`;
const variablePath = (environmentId: string, id: string) => `${environmentPath(environmentId)}/variables/${enc(id)}`;

export const getEnvironments = async (projectId: string): Promise<Environment[]> =>
  (await api.get<Environment[]>(`/projects/${enc(projectId)}/environments`)).data;

export const createEnvironment = async (projectId: string, data: EnvironmentInput): Promise<Environment> =>
  (await api.post<Environment>(`/projects/${enc(projectId)}/environments`, data)).data;

export const updateEnvironment = async (id: string, data: Partial<EnvironmentInput>): Promise<Environment> =>
  (await api.patch<Environment>(environmentPath(id), data)).data;

export const deleteEnvironment = async (id: string): Promise<void> => {
  await api.delete(environmentPath(id));
};

export const getEnvironmentVariables = async (environmentId: string): Promise<EnvironmentVariable[]> =>
  (await api.get<EnvironmentVariable[]>(`${environmentPath(environmentId)}/variables`)).data;

export const createEnvironmentVariable = async (environmentId: string, data: VariableInput): Promise<EnvironmentVariable> =>
  (await api.post<EnvironmentVariable>(`${environmentPath(environmentId)}/variables`, data)).data;

export const updateEnvironmentVariable = async (
  environmentId: string,
  id: string,
  data: Partial<VariableInput>,
): Promise<EnvironmentVariable> => (await api.patch<EnvironmentVariable>(variablePath(environmentId, id), data)).data;

export const deleteEnvironmentVariable = async (environmentId: string, id: string): Promise<void> => {
  await api.delete(variablePath(environmentId, id));
};
