import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const POLL_MS = 1000;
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

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM'; // exists, but belongs to another user
  }
}

/** Tickets of living processes, oldest first. Names sort by arrival: <time>-<counter>-<pid>. */
function waitingTickets(dir) {
  return fs
    .readdirSync(dir)
    .filter((name) => isAlive(Number(name.split('-')[2])))
    .sort();
}

/** Waits, first come first served, for one of `count` machine-wide slots. Returns { slot, release }. */
export async function acquireSlot(basePort, count) {
  const dir = path.join(os.tmpdir(), `proofloop-slots-${basePort}`);
  fs.mkdirSync(dir, { recursive: true });
  const ticket = `${Date.now()}-${String(ticketCounter++).padStart(4, '0')}-${process.pid}`;
  const file = path.join(dir, ticket);
  fs.writeFileSync(file, '');
  try {
    for (let announced = false; ; announced = true) {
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
