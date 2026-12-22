import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { StoredVariable } from '../secrets';
import type { LogBuffer } from './log-buffer';

const SCRIPT_FILE_NAME = /^[a-z0-9][a-z0-9_-]*(\.[a-z0-9_-]+)*\.spec\.ts$/;
const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** Names the tests may not override (runner plumbing). */
const RESERVED_VARIABLES = new Set([
  'BASE_URL', 'CI', 'REPO_DIR', 'HOME', 'PATH', 'PLAYWRIGHT_BROWSERS_PATH', 'PLAYWRIGHT_JSON_OUTPUT_NAME',
]);

export interface SandboxScript {
  fileName: string;
  code: string;
}

const GENERATED_CONFIG = `import { defineConfig, devices } from '@playwright/test';

// Written by the PROOFLOOP worker for generated scripts.
export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: 0,
  workers: 2,
  reporter: [['list'], ['json', { outputFile: '/work/out/generated.json' }]],
  use: {
    baseURL: process.env.BASE_URL || undefined,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
`;

/**
 * Container entrypoint. Paths arrive as env vars (never interpolated into the script).
 * Exit code: 0 only if every suite that ran exited 0.
 */
const RUN_SH = `#!/usr/bin/env bash
set -u
mkdir -p /work/out
status=0
install_deps() {
  if [ -f package-lock.json ]; then npm ci --no-audit --no-fund || npm install --no-audit --no-fund
  elif [ -f package.json ]; then npm install --no-audit --no-fund
  fi
}
if [ -n "\${REPO_DIR:-}" ]; then
  echo "=== Repository tests ($REPO_DIR) ==="
  if [ "$REPO_DIR" != "/work/repo" ] && [ -f /work/repo/package.json ]; then
    (cd /work/repo && install_deps) || echo "[runner] repository root install failed"
  fi
  cd "$REPO_DIR" || exit 1
  if ! install_deps; then echo "[runner] npm install failed"; status=1
  else
    # No-op when the image already has this Playwright version's browsers.
    npx --no-install playwright install || true
    PLAYWRIGHT_JSON_OUTPUT_NAME=/work/out/repo.json npx --no-install playwright test --reporter=list,json || status=1
  fi
fi
if [ -d /work/generated ]; then
  echo "=== Generated scripts ==="
  cd /work/generated || exit 1
  if ! npm install --no-audit --no-fund; then echo "[runner] npm install failed"; status=1
  else
    npx --no-install playwright test || status=1
  fi
fi
exit $status
`;

/** Writes the approved scripts as a small Playwright project. Returns how many were written. */
export async function writeScripts(workspace: string, scripts: SandboxScript[], playwrightVersion: string, log: LogBuffer): Promise<number> {
  const valid = scripts.filter((script) => SCRIPT_FILE_NAME.test(script.fileName));
  if (valid.length !== scripts.length) log.line('[runner] Skipped scripts with invalid file names');
  if (valid.length === 0) return 0;

  const root = path.join(workspace, 'generated');
  await fs.mkdir(path.join(root, 'tests'), { recursive: true });
  await Promise.all(valid.map((script) => fs.writeFile(path.join(root, 'tests', script.fileName), script.code, 'utf8')));
  await fs.writeFile(path.join(root, 'playwright.config.ts'), GENERATED_CONFIG, 'utf8');
  // Same version as the image's browsers (the repository's, when it runs too).
  const manifest = { private: true, devDependencies: { '@playwright/test': playwrightVersion } };
  await fs.writeFile(path.join(root, 'package.json'), JSON.stringify(manifest, null, 2), 'utf8');
  log.line(`[runner] ${valid.length} approved generated script(s)`);
  return valid.length;
}

export const writeEntrypoint = (workspace: string) => fs.writeFile(path.join(workspace, 'run.sh'), RUN_SH, 'utf8');

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0']);
const DOCKER_HOST_NAME = 'host.docker.internal';

/** Inside the container "localhost" is the container itself: point it at the Docker host. */
export function containerBaseUrl(baseUrl: string | null): string | null {
  if (!baseUrl) return null;
  try {
    const url = new URL(baseUrl);
    if (LOCAL_HOSTS.has(url.hostname)) url.hostname = DOCKER_HOST_NAME;
    return url.toString().replace(/\/$/, '');
  } catch {
    return null; // stored before URL validation existed: unusable, and it could inject env lines
  }
}

export interface SandboxEnvironment {
  /** Lines for docker's --env-file. */
  lines: string[];
  baseUrl: string | null;
  /** The tests address the Docker host itself, so its name must resolve. */
  reachHost: boolean;
  /** Names of variables that cannot be passed on. */
  skipped: string[];
}

export function buildEnvironment(baseUrlInput: string | null, repoDir: string | null, variables: StoredVariable[]): SandboxEnvironment {
  const baseUrl = containerBaseUrl(baseUrlInput);
  const lines = ['CI=1'];
  if (baseUrl) lines.push(`BASE_URL=${baseUrl}`);
  if (repoDir) lines.push(`REPO_DIR=${repoDir}`);
  const isUsable = (v: StoredVariable) => VARIABLE_NAME.test(v.key) && !RESERVED_VARIABLES.has(v.key.toUpperCase()) && !/[\r\n\0]/.test(v.value);
  const usable = variables.filter(isUsable);
  lines.push(...usable.map((v) => `${v.key}=${v.value}`));
  return {
    lines,
    baseUrl,
    reachHost: lines.some((line) => line.includes(DOCKER_HOST_NAME)),
    skipped: variables.filter((v) => !isUsable(v)).map((v) => v.key),
  };
}

/** Password part of a base URL such as https://user:secret@staging.example.com. */
export function baseUrlSecrets(baseUrl: string | null): string[] {
  if (!baseUrl || !URL.canParse(baseUrl)) return [];
  const { password } = new URL(baseUrl);
  if (!password) return [];
  try {
    return [password, decodeURIComponent(password)];
  } catch {
    return [password]; // contains a "%" that is not an escape
  }
}
