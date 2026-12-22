import rateLimit from 'express-rate-limit';
import { RedisFallbackStore } from '../../lib/rate-limit-store';
import type { AuthRequest } from '../../middlewares/auth.middleware';

const DEFAULT_LIMIT = 20;
const parsed = Number(process.env.AI_GENERATION_RATE_LIMIT);

/**
 * Generation calls per ORGANIZATION in 10 minutes: every call can cost money at the AI provider.
 * Must run after `authenticate` and `requireRole`, so that VIEWERs cannot use up the budget.
 */
export const generationRateLimiter = rateLimit({
  store: new RedisFallbackStore('ai-generation'),
  windowMs: 10 * 60 * 1000,
  limit: Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_LIMIT,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `org:${(req as AuthRequest).user!.organizationId}`,
  handler: (_req, res) => {
    res.status(429).json({ error: 'Too many generation requests for your organization. Please try again in a few minutes.' });
  },
});
