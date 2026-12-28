import { Response } from 'express';
import { handleError } from '../../utils/http-error';

/**
 * config: settings missing or unusable. auth: credentials refused. rejected: this request refused.
 * unavailable: remote service down, unreachable or rate limiting. unknown_outcome: no answer to a write.
 */
export type IntegrationErrorKind = 'config' | 'auth' | 'rejected' | 'unavailable' | 'unknown_outcome';

/** Expected failure. The message is shown to users: it must never contain a credential or a remote error object. */
export class IntegrationError extends Error {
  constructor(
    readonly kind: IntegrationErrorKind,
    message: string,
    readonly status = 400,
    readonly details?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'IntegrationError';
  }
}

export const configError = (message: string) => new IntegrationError('config', message);
export const notFound = (what: string) => new IntegrationError('config', `${what} not found`, 404);
export const invalidField = (field: string, message: string) =>
  new IntegrationError('config', 'Validation failed', 400, { [field]: [message] });

export function sendIntegrationError(error: unknown, res: Response): void {
  if (error instanceof IntegrationError) {
    res.status(error.status).json({ error: error.message, ...(error.details ? { details: error.details } : {}) });
    return;
  }
  handleError(error, res);
}
