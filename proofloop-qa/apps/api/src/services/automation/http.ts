import type { Response } from 'express';
import type { AuthRequest } from '../../middlewares/auth.middleware';
import { handleError } from '../../utils/http-error';

/** An expected failure with the response it maps to. */
export class AutomationError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: Record<string, string[]>,
  ) {
    super(message);
  }
}

export const notFound = (entity: string) => new AutomationError(404, `${entity} not found`);
export const invalidField = (field: string, message: string) => new AutomationError(400, 'Validation failed', { [field]: [message] });

type Handler = (req: AuthRequest, res: Response) => Promise<void>;

/** Maps every failure to its response, so that the handlers hold only the success path. */
export const handler = (run: Handler): Handler => async (req, res) => {
  try {
    await run(req, res);
  } catch (error) {
    if (!(error instanceof AutomationError)) {
      handleError(error, res);
      return;
    }
    res.status(error.status).json({ error: error.message, ...(error.details ? { details: error.details } : {}) });
  }
};
