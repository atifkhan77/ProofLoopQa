import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { LogBuffer } from './log-buffer';
import { runProcess } from './process';
import { checkRepositoryUrl, type RepositoryTarget } from './repository-url';

const CLONE_TIMEOUT_MS = 2 * 60_000;
const MAX_MANIFEST_BYTES = 20 * 1024 * 1024;
const BRANCH_NAME = /^[A-Za-z0-9._/-]+$/;
const SEMVER = /^\d+\.\d+\.\d+$/;
const CONFIG_FILE = /^playwright\.config\.(ts|js|mjs|cjs|mts|cts)$/;
const CONFIG_SEARCH_DEPTH = 3;

export const isValidBranch = (branch: string) => BRANCH_NAME.test(branch) && !branch.startsWith('-') && !branch.includes('..');

/** `git clone` arguments: no hooks, no redirects, no stored credentials, http(s) transport only. */
export function cloneArgs(target: RepositoryTarget, branch: string | null, directory: string): string[] {
  return [
    '-c', `core.hooksPath=${process.platform === 'win32' ? 'NUL' : '/dev/null'}`,
    '-c', 'protocol.allow=never', '-c', 'protocol.https.allow=always', '-c', 'protocol.http.allow=always',
    // An empty helper resets the list: the host's own Git credentials must not open private repositories.
    '-c', 'credential.helper=',
    '-c', 'http.followRedirects=false',
    ...(target.pin ? ['-c', `http.curloptResolve=${target.pin}`] : []),
    'clone', '--quiet', '--depth', '1', '--single-branch', '--no-recurse-submodules',
    ...(branch ? ['--branch', branch] : []),
    '--', target.url, directory,
  ];
}

/** GitLab redirects "group/repo" to "group/repo.git", and redirects are off: try that name as well. */
const withGitSuffix = (url: string) => (/\.git\/?$/.test(url) ? null : `${url.replace(/\/$/, '')}.git`);

/** Clones on the host. Throws an Error with a message for the run log. */
export async function cloneRepository(
  repository: string,
  branchInput: string | null,
  directory: string,
  log: LogBuffer,
  signal: AbortSignal,
): Promise<void> {
  const branch = branchInput?.trim() || null;
  if (branch && !isValidBranch(branch)) throw new Error('Invalid branch name');
  const target = await checkRepositoryUrl(repository);
  log.line(`[runner] Cloning ${target.url}${branch ? ` (${branch})` : ''}`);

  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', GIT_LFS_SKIP_SMUDGE: '1' };
  const write = (text: string) => log.write(text);
  const fallback = withGitSuffix(target.url);
  for (const url of fallback ? [target.url, fallback] : [target.url]) {
    const clone = await runProcess('git', cloneArgs({ ...target, url }, branch, directory), {
      timeoutMs: CLONE_TIMEOUT_MS, env, signal, onStdout: write, onStderr: write,
    });
    if (clone.code === 0 || signal.aborted) return;
    if (clone.timedOut) throw new Error('git clone timed out');
  }
  throw new Error('git clone failed (private repositories and redirects are not supported)');
}

/** Directory (relative to the repo root, '' = root) holding the Playwright config, or null. */
export async function findPlaywrightConfigDir(repoDir: string): Promise<string | null> {
  const queue: Array<{ rel: string; depth: number }> = [{ rel: '', depth: 0 }];
  while (queue.length) {
    const { rel, depth } = queue.shift()!; // breadth-first: the shallowest config wins
    const entries = await fs.readdir(path.join(repoDir, rel), { withFileTypes: true }).catch(() => []);
    if (entries.some((e) => e.isFile() && CONFIG_FILE.test(e.name))) return rel;
    if (depth >= CONFIG_SEARCH_DEPTH) continue;
    for (const e of entries) {
      if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') {
        queue.push({ rel: rel ? `${rel}/${e.name}` : e.name, depth: depth + 1 });
      }
    }
  }
  return null;
}

/** Repository files are untrusted: links (which could point at host files) and huge files are ignored. */
async function readManifest(file: string): Promise<string | null> {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size > MAX_MANIFEST_BYTES) return null;
    return await fs.readFile(file, 'utf8');
  } catch {
    return null; // missing file: the caller tries the next source
  }
}

function parseJson<T>(text: string | null): T | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null; // malformed manifest: the caller tries the next source
  }
}

interface NpmLock {
  packages?: Record<string, { version?: string }>;
  dependencies?: Record<string, { version?: string }>;
}

interface PackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

async function versionIn(dir: string): Promise<string | null> {
  const lock = parseJson<NpmLock>(await readManifest(path.join(dir, 'package-lock.json')));
  const locked = lock?.packages?.['node_modules/@playwright/test']?.version ?? lock?.dependencies?.['@playwright/test']?.version;
  if (locked && SEMVER.test(locked)) return locked;

  const pnpm = (await readManifest(path.join(dir, 'pnpm-lock.yaml')))?.match(/['/]?@playwright\/test@(\d+\.\d+\.\d+)/);
  if (pnpm) return pnpm[1];

  const yarn = (await readManifest(path.join(dir, 'yarn.lock')))?.match(/"?@playwright\/test@[^\n]*:\n\s+version:?\s+"?(\d+\.\d+\.\d+)/);
  if (yarn) return yarn[1];

  const pkg = parseJson<PackageJson>(await readManifest(path.join(dir, 'package.json')));
  const pinned = (pkg?.devDependencies?.['@playwright/test'] ?? pkg?.dependencies?.['@playwright/test'])?.replace(/^=/, '');
  return pinned && SEMVER.test(pinned) ? pinned : null;
}

/**
 * Exact @playwright/test version the repository installs, from its lockfile (npm, pnpm, yarn) or
 * an exact pin in package.json. Looks in the config directory first, then the repository root
 * (monorepo workspaces lock at the root). null = unknown (e.g. only a "^1.45.0" range).
 */
export async function detectPlaywrightVersion(repoDir: string, configDir: string): Promise<string | null> {
  const dirs = configDir ? [path.join(repoDir, configDir), repoDir] : [repoDir];
  for (const dir of dirs) {
    const version = await versionIn(dir);
    if (version) return version;
  }
  return null;
}
