import type { Response } from 'express';
import type { AuthRequest } from '../../middlewares/auth.middleware';
import { handleError } from '../../utils/http-error';

/** Expected failure with the HTTP status to answer. */
export class EvidenceError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'EvidenceError';
  }
}

export const notFound = (what: string) => new EvidenceError(404, `${what} not found`);

type Handler = (req: AuthRequest, res: Response) => Promise<void>;

export const handler = (run: Handler): Handler => async (req, res) => {
  try {
    await run(req, res);
  } catch (error) {
    if (res.headersSent || res.destroyed) {
      // A download that breaks half-way must look broken, not complete. A client that left is no error.
      if ((error as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error('[evidence] response aborted:', error);
      res.destroy();
      return;
    }
    if (error instanceof EvidenceError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    handleError(error, res);
  }
};
