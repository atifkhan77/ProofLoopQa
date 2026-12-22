import type { Job } from 'bullmq';
import { DelayedError } from 'bullmq';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ updateMany: vi.fn(), findUnique: vi.fn(), findUniqueOrThrow: vi.fn() }));
vi.mock('@proofloop/prisma', () => ({ prisma: { automationExecution: db } }));

import { createJobProcessor, type ProcessorDeps } from '../src/job-processor';
import type { ExecutionJobData } from '../src/queue';
import { collectNoArtifacts } from '../src/sandbox/artifacts';
import type { SandboxInput, SandboxResult } from '../src/sandbox/sandbox';

const result = (status: SandboxResult['status']): SandboxResult => ({
  status, passedCount: 1, failedCount: 0, skippedCount: 0, results: [], artifacts: null, logs: 'log',
});

const setup = (runInSandbox: ProcessorDeps['runInSandbox'], shutdown = new AbortController()) => {
  const notifyRunFailed = vi.fn(async () => undefined);
  const processor = createJobProcessor({ scope: 's', runInSandbox, collectArtifacts: collectNoArtifacts, notifyRunFailed, shutdown: shutdown.signal });
  const moveToDelayed = vi.fn(async () => undefined);
  const job = { data: { executionId: 'run-1' }, moveToDelayed } as unknown as Job<ExecutionJobData>;
  return { processor, job, moveToDelayed, notifyRunFailed, shutdown };
};

/** Data written by each updateMany after the initial claim. */
const writes = () => db.updateMany.mock.calls.slice(1).map(([args]) => ({ guard: args.where.status, data: args.data }));

const untilAborted = ({ signal }: SandboxInput) =>
  new Promise<SandboxResult>((resolve) => {
    const finish = () => resolve(result('ABORTED'));
    if (signal.aborted) finish();
    else signal.addEventListener('abort', finish);
  });

beforeEach(() => {
  vi.resetAllMocks();
  db.updateMany.mockResolvedValue({ count: 1 });
  db.findUniqueOrThrow.mockResolvedValue({ automationProject: { repository: null, branch: null, scripts: [] }, projectEnvironment: null });
});

describe('job processor', () => {
  it('process_runNoLongerPending_doesNotStartASandbox', async () => {
    db.updateMany.mockResolvedValue({ count: 0 });
    const runInSandbox = vi.fn();
    const { processor, job } = setup(runInSandbox);
    await processor.process(job);
    expect(runInSandbox).not.toHaveBeenCalled();
  });

  it('process_passedRun_savesResultGuardedByRunningAndStartTime', async () => {
    const { processor, job, notifyRunFailed } = setup(async () => result('PASSED'));
    await processor.process(job);
    const [claim, save] = db.updateMany.mock.calls.map(([args]) => args);
    expect(save.where).toEqual({ id: 'run-1', status: 'RUNNING', startTime: claim.data.startTime });
    expect(save.data).toMatchObject({ status: 'PASSED', passedCount: 1, logs: 'log' });
    expect(save.data).not.toHaveProperty('artifacts');
    expect(notifyRunFailed).not.toHaveBeenCalled();
    expect(processor.isActive('run-1')).toBe(false);
  });

  it('process_failedRun_notifiesOnlyWhenTheResultWasSaved', async () => {
    const saved = setup(async () => result('FAILED'));
    await saved.processor.process(saved.job);
    expect(saved.notifyRunFailed).toHaveBeenCalledWith('run-1');

    db.updateMany.mockReset().mockResolvedValueOnce({ count: 1 }).mockResolvedValue({ count: 0 });
    const discarded = setup(async () => result('FAILED'));
    await discarded.processor.process(discarded.job);
    expect(discarded.notifyRunFailed).not.toHaveBeenCalled();
  });

  it('process_cancelledWhileRunning_abortsAndNeverWritesAStatus', async () => {
    db.findUnique.mockResolvedValue({ status: 'CANCELLED', startTime: null });
    const { processor, job } = setup(untilAborted);
    await processor.process(job);
    expect(writes()).toEqual([{ guard: 'CANCELLED', data: { logs: 'log' } }]);
  });

  it('process_workerShutdown_handsTheRunBackToTheQueue', async () => {
    const { processor, job, moveToDelayed, shutdown } = setup(untilAborted);
    const running = processor.process(job, 'token');
    shutdown.abort();
    await expect(running).rejects.toBeInstanceOf(DelayedError);
    expect(writes()).toEqual([{ guard: 'RUNNING', data: { status: 'PENDING', startTime: null } }]);
    expect(moveToDelayed).toHaveBeenCalledWith(expect.any(Number), 'token');
  });

  it('process_unexpectedError_marksTheRunFailedWithTheReason', async () => {
    db.findUniqueOrThrow.mockRejectedValue(new Error('variable X could not be decrypted'));
    const { processor, job } = setup(vi.fn());
    await expect(processor.process(job)).rejects.toThrow();
    expect(writes()).toEqual([{ guard: 'RUNNING', data: expect.objectContaining({ status: 'FAILED', logs: expect.stringContaining('variable X') }) }]);
  });
});
