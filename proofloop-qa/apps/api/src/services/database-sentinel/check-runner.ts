import type { DatabaseCheck } from '@proofloop/prisma';
import { TargetError } from './errors';
import type { TargetDatabase } from './executor';
import { evaluateRowCount, evaluateScalar, EXPECTATIONS, type Expectation, type Verdict } from './expectations';
import { guardQuery } from './query-guard';

export type RunnableCheck = Pick<DatabaseCheck, 'query' | 'expectation' | 'expected'>;

export interface CheckOutcome extends Verdict {
  durationMs: number;
  isConnectionProblem: boolean;
}

/** Counting further than this changes nothing about the verdict, only costs the target time. */
const COUNT_CAP: Record<Exclude<Expectation, 'SCALAR_EQUALS'>, number | null> = {
  NO_ROWS: 1000,
  HAS_ROWS: 1,
  ROW_COUNT_EQUALS: null,
};

const isExpectation = (value: string): value is Expectation => (EXPECTATIONS as readonly string[]).includes(value);
const failure = (message: string): Verdict => ({ status: 'ERROR', message });

async function evaluate(target: TargetDatabase, check: RunnableCheck): Promise<Verdict> {
  // Checked on every run too: the rules may have become stricter since the check was saved.
  const guard = guardQuery(check.query);
  if (!guard.ok) return failure(`Query rejected: ${guard.reason}`);
  if (guard.isExplain) return failure('EXPLAIN cannot be used in a check');
  if (!isExpectation(check.expectation)) return failure(`Unknown expectation ${check.expectation}`);
  if (check.expectation === 'SCALAR_EQUALS') return evaluateScalar(await target.select(guard.sql), check.expected);
  return evaluateRowCount(check.expectation, await target.count(guard.sql, COUNT_CAP[check.expectation]), check.expected);
}

/** Never throws for problems of the query or the target database: those are ERROR outcomes. */
export async function runCheck(target: TargetDatabase, check: RunnableCheck, now: () => number = Date.now): Promise<CheckOutcome> {
  const start = now();
  try {
    const verdict = await evaluate(target, check);
    return { ...verdict, durationMs: now() - start, isConnectionProblem: false };
  } catch (error) {
    if (!(error instanceof TargetError)) throw error;
    return { ...failure(error.message), durationMs: now() - start, isConnectionProblem: error.isConnectionProblem };
  }
}
