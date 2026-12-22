import type { Server } from 'node:http';

export interface ShutdownOptions {
  /** Time for load balancers to notice the failing readiness probe before connections are refused. */
  drainDelayMs?: number;
  /** Open requests are cut off after this time. */
  timeoutMs?: number;
  /** Closes database and queue connections once no request needs them any more. */
  cleanUp: () => Promise<void>;
  exit?: (code: number) => void;
}

let shuttingDown = false;
export const isShuttingDown = () => shuttingDown;

const closeServer = (server: Server) =>
  new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));

/** Builds the signal handler: stop accepting, finish open requests, release connections, exit. */
export function createShutdown(server: Server, options: ShutdownOptions): (signal: string) => Promise<void> {
  const { drainDelayMs = 0, timeoutMs = 10_000, cleanUp, exit = process.exit } = options;
  return async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[api] ${signal} received, finishing open requests...`);
    const deadline = setTimeout(() => {
      console.error('[api] shutdown timed out, closing the remaining connections');
      exit(1);
    }, drainDelayMs + timeoutMs);
    try {
      if (drainDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, drainDelayMs));
      await closeServer(server);
      await cleanUp();
      exit(0);
    } catch (error) {
      console.error(`[api] shutdown failed: ${(error as Error).message}`);
      exit(1);
    } finally {
      clearTimeout(deadline);
    }
  };
}

export function installGracefulShutdown(server: Server, options: ShutdownOptions): void {
  const shutdown = createShutdown(server, options);
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
}
