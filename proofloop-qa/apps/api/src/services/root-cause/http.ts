import type { Response } from 'express';
import type { AuthRequest } from '../../middlewares/auth.middleware';
import { handleError } from '../../utils/http-error';

/** An expected failure with the response it maps to. */
export class RootCauseError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'RootCauseError';
  }
}

export const notFound = (what: string) => new RootCauseError(404, `${what} not found`);

type Handler = (req: AuthRequest, res: Response) => Promise<void>;

/** Maps every failure to its response, so that the handlers hold only the success path. */
export const handler = (run: Handler): Handler => async (req, res) => {
  try {
    await run(req, res);
  } catch (error) {
    if (error instanceof RootCauseError) res.status(error.status).json({ error: error.message });
    else handleError(error, res);
  }
};
