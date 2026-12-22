import { api } from '../api-client';

// Mirrors apps/api/src/controllers/database-sentinel.controller.ts.

export interface DatabaseConnectionInfo {
  environmentId: string;
  name: string;
  hasConnectionString: boolean;
  /** '********' when set: the API never returns the connection itself. */
  dbConnectionString: string | null;
  message?: string;
}

export interface ConnectionTestResult {
  ok: boolean;
  serverVersion?: string;
  error?: string;
  durationMs: number;
}

export interface SentinelQueryResult {
  environmentName: string;
  query: string;
  rowCount: number;
  fields: string[];
  /** Numbers that JavaScript cannot hold exactly arrive as text. */
  rows: Array<Record<string, unknown>>;
  truncated: boolean;
  durationMs: number;
  executedAt: string;
}

export interface SchemaTable {
  schema: string;
  table: string;
  type: 'TABLE' | 'VIEW';
  columns: Array<{ name: string; dataType: string; nullable: boolean }>;
}

export interface DatabaseSchema {
  tables: SchemaTable[];
  truncated: boolean;
}

export type Expectation = 'NO_ROWS' | 'HAS_ROWS' | 'ROW_COUNT_EQUALS' | 'SCALAR_EQUALS';
export type CheckStatus = 'PASSED' | 'FAILED' | 'ERROR';

export interface CheckRun {
  id: string;
  status: CheckStatus;
  message: string | null;
  durationMs: number;
  executedBy: { id: string; firstName: string; lastName: string } | null;
  createdAt: string;
}

export interface CheckInput {
  name: string;
  description: string | null;
  query: string;
  expectation: Expectation;
  expected: string | null;
}

export interface DatabaseCheck extends CheckInput {
  id: string;
  environmentId: string;
  lastRun: CheckRun | null;
}

export interface RunAllResult {
  passed: number;
  failed: number;
  errors: number;
  /** Not reached within the time limit. */
  skipped: number;
}

interface ColumnRef {
  schema: string;
  table: string;
  column: string;
}

export type CheckTemplate =
  | { kind: 'ORPHANED_ROWS'; source: ColumnRef; parent: ColumnRef }
  | { kind: 'DUPLICATES'; source: { schema: string; table: string; columns: string[] } }
  | { kind: 'MISSING_VALUES'; source: ColumnRef };

const enc = encodeURIComponent;
const databasePath = (environmentId: string) => `/environments/${enc(environmentId)}/database`;
const checkPath = (checkId: string) => `/database/checks/${enc(checkId)}`;

export const getDatabaseConnection = async (environmentId: string): Promise<DatabaseConnectionInfo> =>
  (await api.get<DatabaseConnectionInfo>(`${databasePath(environmentId)}/connection`)).data;

/** `null` removes the connection. */
export const updateDatabaseConnection = async (environmentId: string, connectionString: string | null): Promise<DatabaseConnectionInfo> =>
  (await api.put<DatabaseConnectionInfo>(`${databasePath(environmentId)}/connection`, { connectionString })).data;

/** Tests `connectionString` without saving it, or the saved connection when omitted. */
export const testDatabaseConnection = async (environmentId: string, connectionString?: string): Promise<ConnectionTestResult> =>
  (await api.post<ConnectionTestResult>(`${databasePath(environmentId)}/connection/test`, { connectionString })).data;

export const executeSentinelQuery = async (environmentId: string, query: string): Promise<SentinelQueryResult> =>
  (await api.post<SentinelQueryResult>(`${databasePath(environmentId)}/query`, { query })).data;

export const getDatabaseSchema = async (environmentId: string): Promise<DatabaseSchema> =>
  (await api.get<DatabaseSchema>(`${databasePath(environmentId)}/schema`)).data;

export const getDatabaseChecks = async (environmentId: string): Promise<DatabaseCheck[]> =>
  (await api.get<DatabaseCheck[]>(`${databasePath(environmentId)}/checks`)).data;

/** Returns a suggestion to review; nothing is saved. */
export const buildDatabaseCheck = async (
  environmentId: string,
  template: CheckTemplate,
): Promise<Pick<CheckInput, 'name' | 'query' | 'expectation'>> =>
  (await api.post<Pick<CheckInput, 'name' | 'query' | 'expectation'>>(`${databasePath(environmentId)}/checks/build`, template)).data;

export const createDatabaseCheck = async (environmentId: string, input: CheckInput): Promise<DatabaseCheck> =>
  (await api.post<DatabaseCheck>(`${databasePath(environmentId)}/checks`, input)).data;

export const updateDatabaseCheck = async (checkId: string, input: CheckInput): Promise<DatabaseCheck> =>
  (await api.patch<DatabaseCheck>(checkPath(checkId), input)).data;

export const deleteDatabaseCheck = async (checkId: string): Promise<void> => {
  await api.delete(checkPath(checkId));
};

export const runDatabaseCheck = async (checkId: string): Promise<CheckRun> => (await api.post<CheckRun>(`${checkPath(checkId)}/run`)).data;

export const runAllDatabaseChecks = async (environmentId: string): Promise<RunAllResult> =>
  (await api.post<RunAllResult>(`${databasePath(environmentId)}/checks/run`)).data;

export const getDatabaseCheckRuns = async (checkId: string, page: { limit: number; offset: number }): Promise<{ runs: CheckRun[]; total: number }> => {
  const response = await api.get<CheckRun[]>(`${checkPath(checkId)}/runs`, { params: page });
  return { runs: response.data, total: Number(response.headers['x-total-count']) };
};
