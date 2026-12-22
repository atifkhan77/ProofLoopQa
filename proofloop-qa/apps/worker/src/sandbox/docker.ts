import { spawn } from 'node:child_process';
import { runProcess, type ProcessResult } from './process';
import { readSingleFile } from './tar';

export const LABEL_SCOPE = 'proofloop.scope';
export const LABEL_EXECUTION = 'proofloop.execution';
const DEFAULT_NETWORK = 'proofloop-sandbox';
const MAX_QUIET_OUTPUT = 64_000;
const TAR_OVERHEAD = 8 * 1024;

export interface QuietResult extends ProcessResult {
  output: string;
}

/** Docker housekeeping command; the output is returned instead of logged. */
export async function docker(args: string[], timeoutMs = 60_000, signal?: AbortSignal): Promise<QuietResult> {
  let output = '';
  const collect = (text: string) => {
    if (output.length < MAX_QUIET_OUTPUT) output += text;
  };
  const result = await runProcess('docker', args, { timeoutMs, signal, onStdout: collect, onStderr: collect });
  return { ...result, output };
}

export interface ContainerSpec {
  name: string;
  scope: string;
  executionId: string;
  image: string;
  network: string;
  envFile: string;
  /** Resolve host.docker.internal: only needed when the tests target the Docker host itself. */
  reachHost: boolean;
  command: string[];
}

/** `docker create` arguments. Everything the untrusted code could abuse is limited here. */
export function createContainerArgs(spec: ContainerSpec): string[] {
  const memory = process.env.SANDBOX_MEMORY || '4g';
  return [
    'create', '--name', spec.name, '--init',
    '--label', `${LABEL_SCOPE}=${spec.scope}`, '--label', `${LABEL_EXECUTION}=${spec.executionId}`,
    '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    // memory-swap equal to memory: no extra swap on top of the limit.
    '--memory', memory, '--memory-swap', memory, '--cpus', process.env.SANDBOX_CPUS || '2',
    '--pids-limit', '1024', '--ulimit', 'core=0', '--shm-size', '1g',
    // Output is streamed to the capped log buffer; a json-file log could fill the host's disk.
    '--log-driver', 'none',
    '--network', spec.network,
    ...(spec.reachHost ? ['--add-host', 'host.docker.internal:host-gateway'] : []),
    '--env-file', spec.envFile, '-w', '/work',
    spec.image, ...spec.command,
  ];
}

/**
 * Network for the sandboxes: SANDBOX_NETWORK (e.g. one with egress filtering), or a dedicated
 * bridge on which containers cannot reach each other.
 */
export async function ensureNetwork(): Promise<{ network: string } | { error: string }> {
  const configured = process.env.SANDBOX_NETWORK;
  const network = configured || DEFAULT_NETWORK;
  if ((await docker(['network', 'inspect', network])).code === 0) return { network };
  if (configured) return { error: `Docker network ${network} (SANDBOX_NETWORK) does not exist` };
  const created = await docker(['network', 'create', '--driver', 'bridge', '-o', 'com.docker.network.bridge.enable_icc=false', network]);
  // Another worker may have created it in the meantime.
  if (created.code === 0 || (await docker(['network', 'inspect', network])).code === 0) return { network };
  return { error: `Could not create the sandbox network: ${created.output.trim()}` };
}

/** Removes containers (running or not). Returns false when Docker refused. */
export async function removeContainers(names: string[]): Promise<boolean> {
  if (names.length === 0) return true;
  return (await docker(['rm', '--force', '--volumes', ...names])).code === 0;
}

/** Sandboxes of one queue scope, optionally of one run. */
export async function listContainers(scope: string, executionId?: string): Promise<Array<{ id: string; executionId: string }>> {
  const filters = ['--filter', `label=${LABEL_SCOPE}=${scope}`];
  if (executionId) filters.push('--filter', `label=${LABEL_EXECUTION}=${executionId}`);
  const listed = await docker(['ps', '--all', '--no-trunc', ...filters, '--format', `{{.ID}} {{.Label "${LABEL_EXECUTION}"}}`]);
  if (listed.code !== 0) return [];
  return listed.output
    .split('\n')
    .map((line) => line.trim().split(' '))
    .filter((parts) => parts.length === 2)
    .map(([id, execution]) => ({ id, executionId: execution }));
}

/**
 * Reads one regular file out of a container, or null when it is missing, a link, or larger than
 * `maxBytes`. The content never touches the host's disk.
 */
export function readContainerFile(container: string, file: string, maxBytes: number, timeoutMs = 120_000): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const child = spawn('docker', ['cp', `${container}:${file}`, '-'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const chunks: Buffer[] = [];
    let size = 0;
    let rejected = false;
    const reject = () => {
      rejected = true;
      child.kill();
    };
    const timer = setTimeout(reject, timeoutMs);
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes + TAR_OVERHEAD) reject();
      else if (!rejected) chunks.push(chunk);
    });
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      resolve(ok && !rejected ? readSingleFile(Buffer.concat(chunks)) : null);
    };
    child.on('error', () => finish(false));
    child.on('close', (code) => finish(code === 0));
  });
}
