import { z } from 'zod';

export const CATEGORIES = [
  'ASSERTION_MISMATCH',
  'LOCATOR_NOT_FOUND',
  'STRICT_MODE_VIOLATION',
  'TIMEOUT',
  'NETWORK',
  'DNS_TLS',
  'HTTP_CLIENT_ERROR',
  'HTTP_SERVER_ERROR',
  'AUTHENTICATION',
  'SCRIPT_ERROR',
  'DEPENDENCY',
  'BROWSER_CRASH',
  'OUT_OF_MEMORY',
  'INFRASTRUCTURE',
  'UNKNOWN',
] as const;
export const CONFIDENCES = ['LOW', 'MEDIUM', 'HIGH'] as const;
/** TEST_ERROR: a test's own error. RUNNER: written by the worker. LOG: any other console line. DEFECT: typed by a person. */
export const EVIDENCE_SOURCES = ['TEST_ERROR', 'RUNNER', 'LOG', 'DEFECT'] as const;

export type Category = (typeof CATEGORIES)[number];
export type Confidence = (typeof CONFIDENCES)[number];
export type EvidenceSource = (typeof EVIDENCE_SOURCES)[number];

const failureSchema = z.object({
  /** null: the run failed as a whole, not in one test. */
  title: z.string().nullable(),
  file: z.string().nullable(),
  category: z.enum(CATEGORIES),
  confidence: z.enum(CONFIDENCES),
  /** Equal for failures that look the same (see signature.ts). */
  signature: z.string(),
  evidence: z.object({ source: z.enum(EVIDENCE_SOURCES), excerpt: z.string() }).nullable(),
});

/** Stored in rootCauseAnalysis. Also used to read it back: rows of another shape count as "no details". */
export const analysisSchema = z.object({
  hypothesis: z.string(),
  likelyCulprit: z.string(),
  severityAssessment: z.string(),
  suggestedRemediation: z.string(),
  category: z.enum(CATEGORIES),
  confidence: z.enum(CONFIDENCES),
  confidenceReason: z.string(),
  source: z.enum(['RULE_BASED', 'AI']),
  model: z.string().nullable(),
  /** The most telling failures, at most MAX_STORED_FAILURES. */
  failures: z.array(failureSchema),
  failureCount: z.number(),
  categories: z.array(z.object({ category: z.enum(CATEGORIES), count: z.number() })),
  /** Information that would have allowed a better answer. */
  missing: z.array(z.string()),
  analysedAt: z.string(),
});

export type Failure = z.infer<typeof failureSchema>;
export type RootCauseAnalysis = z.infer<typeof analysisSchema>;
