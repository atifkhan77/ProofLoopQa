/**
 * Runs Playwright tests in a throwaway Docker container.
 *
 * Security model: repository code (npm lifecycle scripts, playwright.config, the tests themselves)
 * and LLM-generated scripts are untrusted. They only ever execute inside the container, which gets
 * a COPY of the workspace (no bind mount), no host secrets (only the run's environment variables),
 * no capabilities, resource limits and its own network. The host only runs `git clone` against a
 * checked public address, and reads size-capped regular files back out of the container.
 */
import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Prisma } from '@proofloop/prisma';
import { createSecretMasker, type SecretMasker, type StoredVariable } from '../secrets';
import { collectNoArtifacts, type ArtifactCollector } from './artifacts';
import { createContainerArgs, docker, ensureNetwork, listContainers, readContainerFile, removeContainers } from './docker';
import { DEFAULT_RUNTIME, pullIfMissing, resolveRuntime, type Runtime } from './image';
import { removeTempDir, tempDirPrefix } from './leftovers';
import { LogBuffer } from './log-buffer';
import { runProcess, type ProcessResult } from './process';
import { collectResults, parseReport, reportErrors, summarize, type JsonReport, type TestResult } from './report';
import { cloneRepository, detectPlaywrightVersion, findPlaywrightConfigDir } from './repository';
import { baseUrlSecrets, buildEnvironment, writeEntrypoint, writeScripts, type SandboxScript } from './workspace';

const RUN_TIMEOUT_MS = Number(process.env.RUN_TIMEOUT_MS) || 20 * 60_000;
const MAX_LOG_CHARS = 64_000;
const MAX_REPORT_BYTES = 20 * 1024 * 1024;

export interface SandboxInput {
  executionId: string;
  /** Queue scope, stored as a container label (see queueScope). */
  scope: string;
  repository: string | null;
  branch: string | null;
  scripts: SandboxScript[];
  baseUrl: string | null;
  /** Decrypted variables of the run's environment (passed to the tests). */
  variables: StoredVariable[];
  /** Aborting stops the container and resolves with status ABORTED. */
  signal: AbortSignal;
  collectArtifacts?: ArtifactCollector;
}

export interface SandboxResult {
  status: 'PASSED' | 'FAILED' | 'ABORTED';
  passedCount: number;
  failedCount: number;
  skippedCount: number;
  results: TestResult[];
  artifacts: Prisma.InputJsonValue | null;
  logs: string;
}

interface RunContext {
  input: SandboxInput;
  root: string;
  workspace: string;
  container: string;
  log: LogBuffer;
  masker: SecretMasker;
}

interface Plan {
  runtime: Runtime;
  /** Directory of the repository's Playwright project inside the container, or null. */
  repoDir: string | null;
  hasScripts: boolean;
}

type Outcome = Omit<SandboxResult, 'logs'>;

const outcome = (status: SandboxResult['status']): Outcome => ({
  status, passedCount: 0, failedCount: 0, skippedCount: 0, results: [], artifacts: null,
});

async function prepareRepository(ctx: RunContext): Promise<{ repoDir: string | null; runtime: Runtime }> {
  const { input, log } = ctx;
  if (!input.repository) return { repoDir: null, runtime: DEFAULT_RUNTIME };
  const checkout = path.join(ctx.workspace, 'repo');
  await cloneRepository(input.repository, input.branch, checkout, log, input.signal);
  input.signal.throwIfAborted();
  const configDir = await findPlaywrightConfigDir(checkout);
  if (configDir === null) {
    log.line('[runner] No playwright.config.* found in the repository (searched 3 levels deep); repository tests skipped');
    return { repoDir: null, runtime: DEFAULT_RUNTIME };
  }
  const version = await detectPlaywrightVersion(checkout, configDir);
  // Match the image to the repository's Playwright so its browsers are already installed.
  return { repoDir: path.posix.join('/work/repo', configDir), runtime: await resolveRuntime(version, log, input.signal) };
}

async function prepareWorkspace(ctx: RunContext): Promise<Plan> {
  await fs.mkdir(ctx.workspace, { recursive: true });
  const { repoDir, runtime } = await prepareRepository(ctx);
  const written = await writeScripts(ctx.workspace, ctx.input.scripts, runtime.version, ctx.log);
  if (!repoDir && written === 0) throw new Error('Nothing to run: no Playwright tests in the repository and no approved scripts.');
  await writeEntrypoint(ctx.workspace);
  return { runtime, repoDir, hasScripts: written > 0 };
}

/** Values go through an env file, so they never appear in the host's process list. */
async function writeEnvFile(ctx: RunContext, repoDir: string | null): Promise<{ envFile: string; reachHost: boolean }> {
  const environment = buildEnvironment(ctx.input.baseUrl, repoDir, ctx.input.variables);
  for (const key of environment.skipped) {
    ctx.log.line(`[runner] Environment variable ${key} skipped (reserved, invalid name, or multi-line value)`);
  }
  if (environment.baseUrl) ctx.log.line(`[runner] BASE_URL=${environment.baseUrl}`);
  const envFile = path.join(ctx.root, 'run.env'); // outside the workspace: never copied into the container
  await fs.writeFile(envFile, `${environment.lines.join('\n')}\n`, { encoding: 'utf8', mode: 0o600 });
  return { envFile, reachHost: environment.reachHost };
}

async function createContainer(ctx: RunContext, plan: Plan): Promise<void> {
  const { input, log } = ctx;
  const { envFile, reachHost } = await writeEnvFile(ctx, plan.repoDir);
  const network = await ensureNetwork();
  if ('error' in network) throw new Error(network.error);
  if (!(await pullIfMissing(plan.runtime.image, log, input.signal))) {
    input.signal.throwIfAborted();
    throw new Error(`Could not pull the image ${plan.runtime.image}`);
  }
  // Left by a crashed attempt of the same run.
  await removeContainers((await listContainers(input.scope, input.executionId)).map((container) => container.id));

  const args = createContainerArgs({
    name: ctx.container, scope: input.scope, executionId: input.executionId, image: plan.runtime.image,
    network: network.network, envFile, reachHost, command: ['bash', '/work/run.sh'],
  });
  const created = await docker(args, 120_000);
  if (created.code !== 0) throw new Error(`docker create failed: ${created.output.trim()}`);
  const copied = await docker(['cp', `${ctx.workspace}${path.sep}.`, `${ctx.container}:/work`], 300_000, input.signal);
  input.signal.throwIfAborted();
  if (copied.code !== 0) throw new Error(`docker cp failed: ${copied.output.trim()}`);
}

/** Streams the container's output into the log until it exits, times out or the run is aborted. */
async function startContainer(ctx: RunContext, image: string): Promise<ProcessResult> {
  const { log } = ctx;
  log.line(`[runner] Starting sandbox ${image}`);
  const started = Date.now();
  const write = (text: string) => log.write(text);
  const exec = await runProcess('docker', ['start', '--attach', ctx.container], {
    timeoutMs: RUN_TIMEOUT_MS, signal: ctx.input.signal, onStdout: write, onStderr: write,
  });
  // Ending the attached client does not stop the container.
  if (exec.timedOut || ctx.input.signal.aborted) await docker(['kill', ctx.container]);
  log.line(`[runner] Sandbox exited with code ${exec.code ?? 'n/a'} after ${Math.round((Date.now() - started) / 1000)}s`);
  return exec;
}

async function readReports(ctx: RunContext, plan: Plan) {
  const expected = [
    ...(plan.repoDir ? [{ file: 'repo.json', prefix: 'repo/' }] : []),
    ...(plan.hasScripts ? [{ file: 'generated.json', prefix: 'generated/' }] : []),
  ];
  const reports: JsonReport[] = [];
  const results: TestResult[] = [];
  let reportsOk = true;
  for (const { file, prefix } of expected) {
    const report = parseReport(await readContainerFile(ctx.container, `/work/out/${file}`, MAX_REPORT_BYTES));
    if (!report) {
      reportsOk = false;
      ctx.log.line(`[runner] No usable Playwright report for ${prefix.slice(0, -1)} tests (install or config error, see log above)`);
      continue;
    }
    const errors = reportErrors(report, ctx.masker);
    for (const error of errors) ctx.log.line(`[playwright] ${error}`);
    reportsOk &&= errors.length === 0;
    reports.push(report);
    results.push(...collectResults(report, prefix, ctx.masker));
  }
  return { reports, results, reportsOk };
}

/** Artifacts are a bonus: failing to collect them must not change the result of the run. */
async function runCollector(ctx: RunContext, plan: Plan, reports: JsonReport[]): Promise<Prisma.InputJsonValue | null> {
  const outputDirs = [
    ...(plan.repoDir ? [`${plan.repoDir}/test-results`] : []),
    ...(plan.hasScripts ? ['/work/generated/test-results'] : []),
  ];
  const collect = ctx.input.collectArtifacts ?? collectNoArtifacts;
  try {
    return await collect({
      executionId: ctx.input.executionId, container: ctx.container, outputDirs, reports, masker: ctx.masker, signal: ctx.input.signal,
    });
  } catch (error) {
    ctx.log.line(`[runner] Artifacts could not be collected: ${(error as Error).message}`);
    return null;
  }
}

async function execute(ctx: RunContext): Promise<Outcome> {
  const { signal } = ctx.input;
  const server = await docker(['version', '--format', '{{.Server.Version}}'], 30_000);
  if (server.code !== 0) throw new Error('Docker is not available on the worker host. Start Docker and retry.');
  signal.throwIfAborted();
  const plan = await prepareWorkspace(ctx);
  signal.throwIfAborted();
  await createContainer(ctx, plan);
  const exec = await startContainer(ctx, plan.runtime.image);
  signal.throwIfAborted();

  const { reports, results, reportsOk } = await readReports(ctx, plan);
  const { reason, ...summary } = summarize(results, { exitCode: exec.code, timedOut: exec.timedOut, reportsOk });
  if (reason) ctx.log.line(`[runner] ${reason}`);
  const artifacts = await runCollector(ctx, plan, reports);
  signal.throwIfAborted();
  return { ...summary, artifacts };
}

async function cleanUp(ctx: RunContext): Promise<void> {
  // Fails harmlessly when the container was never created; the periodic sweep is the safety net.
  await removeContainers([ctx.container]);
  await removeTempDir(ctx.root).catch((error: Error) => console.error(`[sandbox] Could not remove ${ctx.root}: ${error.message}`));
}

export async function runInSandbox(input: SandboxInput): Promise<SandboxResult> {
  const root = await fs.mkdtemp(tempDirPrefix(input.scope, input.executionId));
  const ctx: RunContext = {
    input,
    root,
    workspace: path.join(root, 'ws'),
    // Random suffix: a re-delivered run must never share a name with the attempt it replaces.
    container: `proofloop-run-${input.executionId}-${randomBytes(3).toString('hex')}`,
    log: new LogBuffer(MAX_LOG_CHARS),
    masker: createSecretMasker([...input.variables.filter((v) => v.isSecret).map((v) => v.value), ...baseUrlSecrets(input.baseUrl)]),
  };
  let result: Outcome;
  try {
    result = await execute(ctx);
  } catch (error) {
    if (!input.signal.aborted) ctx.log.line(`[runner] ${(error as Error).message}`);
    result = outcome(input.signal.aborted ? 'ABORTED' : 'FAILED');
  } finally {
    await cleanUp(ctx);
  }
  return { ...result, logs: ctx.log.render(ctx.masker) };
}
