import type { Prisma } from '@proofloop/prisma';
import type { SecretMasker } from '../secrets';
import type { JsonReport } from './report';

/** What a collector can use while the stopped container still exists. */
export interface ArtifactContext {
  executionId: string;
  /** Stopped container. Read files with readContainerFile() from ./docker: it refuses links and caps the size. */
  container: string;
  /** Playwright output directories inside the container (screenshots, videos, traces). */
  outputDirs: string[];
  /** Parsed Playwright reports; `results[].attachments[].path` are absolute container paths. */
  reports: JsonReport[];
  /** Masks the run's secret values in text artifacts. */
  masker: SecretMasker;
  /** Aborted when the run is cancelled or the worker shuts down. */
  signal: AbortSignal;
}

/** Returns the value for AutomationExecution.artifacts, or null when there is nothing to store. */
export type ArtifactCollector = (context: ArtifactContext) => Promise<Prisma.InputJsonValue | null>;

/** Default: collects nothing. The Evidence module replaces it where index.ts wires the processor. */
export const collectNoArtifacts: ArtifactCollector = async () => null;
