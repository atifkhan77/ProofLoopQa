import http from 'node:http';
import { expect, request, type APIRequestContext } from '@playwright/test';
import { prisma } from '@proofloop/prisma';
import { API_ORIGIN, TARGET_PORT } from './env';

/** One organization with all roles, a second organization, and a project for API Intelligence specs. */
const API = `${API_ORIGIN}/api/`;

export interface ApiWorkspace {
  admin: APIRequestContext;
  engineer: APIRequestContext;
  viewer: APIRequestContext;
  other: APIRequestContext;
  anon: APIRequestContext;
  adminToken: string;
  adminId: string;
  organizationId: string;
  projectId: string;
  registerOrg(tag: string): Promise<APIRequestContext>;
  dispose(): Promise<void>;
}

export async function createApiWorkspace(name: string): Promise<ApiWorkspace> {
  const runId = `${name}-${Date.now()}`;
  const orgPrefix = `E2E ${runId}`;
  const contexts: APIRequestContext[] = [];
  const client = async (token?: string) => {
    const context = await request.newContext({ baseURL: API, extraHTTPHeaders: token ? { Authorization: `Bearer ${token}` } : {} });
    contexts.push(context);
    return context;
  };
  const anon = await client();
  const register = async (tag: string) => {
    const response = await anon.post('auth/register', {
      data: { email: `e2e-${runId}-${tag}@example.com`, password: 'Passw0rd!', firstName: 'Api', lastName: tag, organizationName: `${orgPrefix} ${tag}` },
    });
    expect(response.status(), await response.text()).toBe(201);
    return (await response.json()) as { token: string; user: { id: string; organizationId: string } };
  };

  const owner = await register('admin');
  const { organizationId } = owner.user;
  const member = async (role: 'QA_ENGINEER' | 'VIEWER') => {
    const user = await register(role.toLowerCase());
    await prisma.user.update({ where: { id: user.user.id }, data: { role, organizationId } });
    return client(user.token);
  };
  const admin = await client(owner.token);
  const project = await admin.post('projects', { data: { name: `Project ${runId}` } });
  expect(project.status()).toBe(201);

  return {
    anon,
    admin,
    engineer: await member('QA_ENGINEER'),
    viewer: await member('VIEWER'),
    other: await client((await register('other')).token),
    adminToken: owner.token,
    adminId: owner.user.id,
    organizationId,
    projectId: (await project.json()).id,
    registerOrg: async (tag) => client((await register(tag)).token),
    dispose: async () => {
      await Promise.all(contexts.map((c) => c.dispose()));
      await prisma.organization.deleteMany({ where: { name: { startsWith: orgPrefix } } });
      await prisma.$disconnect();
    },
  };
}

/** POST that must succeed; returns the created entity. */
export async function create<T extends { id: string }>(as: APIRequestContext, path: string, data: unknown): Promise<T> {
  const response = await as.post(path, { data });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()) as T;
}

/** Local server on the only address the API may reach in tests. */
export function listenOnTarget(handler: http.RequestListener): Promise<http.Server> {
  const server = http.createServer(handler);
  return new Promise((resolve) => server.listen(TARGET_PORT, '127.0.0.1', () => resolve(server)));
}
export const closeServer = (server: http.Server | undefined) => new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
