import { spawn } from 'node:child_process';

export interface ProcessResult {
  code: number | null;
  timedOut: boolean;
}

export interface ProcessOptions {
  timeoutMs: number;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  onStdout?: (text: string) => void;
  onStderr?: (text: string) => void;
}

/** After a kill, wait this long for the output to close: a grandchild may keep the pipes open. */
const KILL_GRACE_MS = 2_000;

/** Runs a host command without a shell. Never rejects; a command that cannot start has code null. */
export function runProcess(cmd: string, args: string[], options: ProcessOptions): Promise<ProcessResult> {
  if (options.signal?.aborted) return Promise.resolve({ code: null, timedOut: false });
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { env: options.env ?? process.env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let timedOut = false;
    let killTimer: NodeJS.Timeout | undefined;

    const finish = (code: number | null) => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      options.signal?.removeEventListener('abort', kill);
      resolve({ code, timedOut });
    };
    const kill = () => {
      child.kill();
      killTimer ??= setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
        finish(null);
      }, KILL_GRACE_MS);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, options.timeoutMs);
    options.signal?.addEventListener('abort', kill, { once: true });

    // setEncoding (not chunk.toString) keeps multi-byte characters intact across chunks.
    child.stdout.setEncoding('utf8').on('data', (text: string) => options.onStdout?.(text));
    child.stderr.setEncoding('utf8').on('data', (text: string) => options.onStderr?.(text));
    child.on('error', (error) => {
      options.onStderr?.(`[runner] Failed to start ${cmd}: ${error.message}\n`);
      finish(null);
    });
    child.on('close', finish);
  });
}
