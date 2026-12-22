import type { Response } from 'express';
import type { AuthRequest } from '../../middlewares/auth.middleware';
import { handleError } from '../../utils/http-error';

/** Expected failure of a test cycle or regression operation. `body` is merged into the JSON response. */
export class CycleError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'CycleError';
  }
}

export const notFound = (what: string) => new CycleError(404, `${what} not found`);
export const invalidField = (field: string, message: string) =>
  new CycleError(400, 'Validation failed', { details: { [field]: [message] } });

type Handler = (req: AuthRequest, res: Response) => Promise<void>;

/** Turns expected failures into their status; everything else goes to the shared handler. */
export const handle =
  (action: Handler): Handler =>
  async (req, res) => {
    try {
      await action(req, res);
    } catch (error) {
      if (error instanceof CycleError) {
        res.status(error.status).json({ error: error.message, ...error.body });
        return;
      }
      handleError(error, res);
    }
  };
