import type { Response } from 'express';
import { handleError } from '../../utils/http-error';

/** Expected refusal. Thrown inside a transaction it also rolls the transaction back. */
export class Reject extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Per-field messages, same shape as validation errors. */
    readonly details?: Record<string, string[]>,
  ) {
    super(message);
  }
}

export const rejectField = (field: string, message: string) => new Reject(400, 'Validation failed', { [field]: [message] });

export function respondWithError(error: unknown, res: Response): void {
  if (error instanceof Reject) {
    res.status(error.status).json(error.details ? { error: error.message, details: error.details } : { error: error.message });
    return;
  }
  handleError(error, res);
}
