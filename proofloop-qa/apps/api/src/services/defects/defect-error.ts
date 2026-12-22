import { Response } from 'express';
import { handleError } from '../../utils/http-error';

/** Expected failure of a defect operation, with the HTTP status and body to answer. */
export class DefectError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'DefectError';
  }
}

export const notFound = (what: string) => new DefectError(404, `${what} not found`);
export const invalidField = (field: string, message: string) => new DefectError(400, 'Validation failed', { [field]: [message] });

export function sendDefectError(error: unknown, res: Response): void {
  if (error instanceof DefectError) {
    res.status(error.status).json({ error: error.message, ...(error.details ? { details: error.details } : {}) });
    return;
  }
  handleError(error, res);
}
