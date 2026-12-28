import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listContainers, removeContainers } from './docker';

const TEMP_NAME = /^proofloop-([0-9a-f]{12})-([0-9a-f-]{36})-[A-Za-z0-9]{6}$/;

/** Prefix for fs.mkdtemp; the name tells a later worker which run and queue it belongs to. */
export const tempDirPrefix = (scope: string, executionId: string) => path.join(os.tmpdir(), `proofloop-${scope}-${executionId}-`);

/** Run ID of a sandbox temp directory created for this queue scope, or null for anything else. */
export function parseTempDirName(name: string, scope: string): string | null {
  const match = TEMP_NAME.exec(name);
  return match && match[1] === scope ? match[2] : null;
}

/** Retries: on Windows a just-killed process can keep files locked for a moment. */
export const removeTempDir = (dir: string) => fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });

/**
 * Removes containers and temp directories of crashed workers. `isLive` says whether some worker
 * still holds the run; only resources labelled with this queue scope are ever considered.
 */
export async function sweepLeftovers(scope: string, isLive: (executionId: string) => Promise<boolean>): Promise<number> {
  const stale: string[] = [];
  for (const container of await listContainers(scope)) {
    if (!(await isLive(container.executionId))) stale.push(container.id);
  }
  await removeContainers(stale);

  let removed = stale.length;
  for (const name of await fs.readdir(os.tmpdir())) {
    const executionId = parseTempDirName(name, scope);
    if (!executionId || (await isLive(executionId))) continue;
    await removeTempDir(path.join(os.tmpdir(), name));
    removed++;
  }
  return removed;
}
