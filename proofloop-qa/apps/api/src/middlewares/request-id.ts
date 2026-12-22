import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/** Accepted from the proxy only in this form: the value ends up in logs and in a response header. */
const VALID_ID = /^[A-Za-z0-9_-]{8,64}$/;

/** Sets X-Request-Id on the response, so that a user's error report can be matched to the server log. */
export function requestId(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.get('x-request-id');
  res.setHeader('X-Request-Id', incoming && VALID_ID.test(incoming) ? incoming : randomUUID());
  next();
}
