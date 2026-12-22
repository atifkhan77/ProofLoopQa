import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const POLL_MS = 1000;
const STALE_MS = 60_000;
let ticketCounter = 0;

/** Holds a loopback port as a mutex: the OS frees it when the process dies, so locks never go stale. */
function tryLock(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(null));
    server.listen({ port, host: '127.0.0.1', exclusive: true }, () => {
      server.unref();
      resolve(server);
    });
  });
}

/**
 * Tickets that are still being refreshed, oldest first (names sort by arrival). A killed process stops
 * refreshing. Checking its process ID instead is not safe: Windows reuses IDs quickly.
 */
function waitingTickets(dir) {
  const oldest = Date.now() - STALE_MS;
  return fs
    .readdirSync(dir)
    .filter((name) => (fs.statSync(path.join(dir, name), { throwIfNoEntry: false })?.mtimeMs ?? 0) > oldest)
    .sort();
}

/**
 * Waits, first come first served, for one of `limit` machine-wide slots. `limit` may be a function: it is
 * asked again on every attempt. Returns { slot, release }.
 */
export async function acquireSlot(basePort, limit) {
  const dir = path.join(os.tmpdir(), `proofloop-slots-${basePort}`);
  fs.mkdirSync(dir, { recursive: true });
  const ticket = `${Date.now()}-${String(ticketCounter++).padStart(4, '0')}-${process.pid}`;
  const file = path.join(dir, ticket);
  try {
    for (let announced = false; ; announced = true) {
      const count = typeof limit === 'function' ? limit() : limit;
      fs.writeFileSync(file, ''); // refreshes the modification time
      if (waitingTickets(dir).indexOf(ticket) < count) {
        for (let slot = 0; slot < count; slot++) {
          const server = await tryLock(basePort + slot);
          if (server) return { slot, release: () => server.close() };
        }
      }
      if (!announced) console.log(`[slots] all ${count} slots busy, waiting...`);
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
  } finally {
    fs.rmSync(file, { force: true });
  }
}
