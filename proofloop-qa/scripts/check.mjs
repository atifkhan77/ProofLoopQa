/** Type checks one or more workspaces (api, web, worker), at most two at a time machine-wide. */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { acquireSlot } from './lib-slots.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const projects = {
  api: ['-p', 'apps/api/tsconfig.json', '--noEmit'],
  worker: ['-p', 'apps/worker/tsconfig.json', '--noEmit'],
  web: ['-p', 'apps/web/tsconfig.app.json', '--noEmit'],
};
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(projects);
const { release } = await acquireSlot(45200, 2);
let failed = false;
for (const name of wanted) {
  if (!projects[name]) throw new Error(`Unknown workspace "${name}"`);
  const result = spawnSync(process.execPath, [path.join(root, 'node_modules/typescript/bin/tsc'), ...projects[name]], { cwd: root, stdio: 'inherit' });
  console.log(`[check] ${name}: ${result.status === 0 ? 'ok' : 'FAILED'}`);
  failed ||= result.status !== 0;
}
release();
process.exit(failed ? 1 : 0);
