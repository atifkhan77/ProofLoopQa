import type { Role } from '@proofloop/prisma';
import type { AssertionResult } from '../../utils/assertions';
import { REDACTED } from '../../utils/redact';

interface ViewableExecution {
  errorMessage: string | null;
  responseBody?: unknown;
  responseHeaders?: unknown;
  assertionResults?: unknown;
}

const hidden = (value: unknown, message: string) => (value !== null ? { _redacted: message } : null);

/**
 * API-38: VIEWERs see the outcome (status, HTTP code, timing, which rules passed) but no response
 * content. `!== null`, not truthiness: falsy bodies (0, false, "") are payload too.
 */
export function toExecutionView<T extends ViewableExecution>(execution: T, role: Role): T {
  if (role !== 'VIEWER') return execution;
  const view: T = {
    ...execution,
    errorMessage: execution.errorMessage !== null ? 'Execution or assertion failed [details redacted for VIEWER]' : null,
  };
  if ('responseBody' in execution) view.responseBody = hidden(execution.responseBody, 'Response body hidden for VIEWER role');
  if ('responseHeaders' in execution) view.responseHeaders = hidden(execution.responseHeaders, 'Response headers hidden for VIEWER role');
  if (Array.isArray(execution.assertionResults)) {
    view.assertionResults = (execution.assertionResults as AssertionResult[]).map((r) => ({ ...r, actual: REDACTED }));
  }
  return view;
}
