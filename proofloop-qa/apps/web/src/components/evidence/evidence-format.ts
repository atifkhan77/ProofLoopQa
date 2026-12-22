import type { ArtifactType, EvidenceArtifact } from '@/lib/api/evidence';

export const TYPE_LABELS: Record<ArtifactType, string> = {
  screenshot: 'Image',
  video: 'Video',
  trace: 'Playwright trace',
  archive: 'ZIP archive',
  text: 'Text',
  log: 'Log',
  har: 'Network log',
  other: 'File',
};

/** Codes from apps/worker/src/evidence/collector.ts. */
const SKIP_REASONS: Record<string, string> = {
  COUNT_LIMIT: 'more than 50 files in this run',
  RUN_SIZE_LIMIT: 'the files of this run exceed 200 MB',
  FILE_SIZE_LIMIT: 'too large (images 10 MB, text 1 MB, other files 50 MB)',
  TIME_LIMIT: 'copying the files took too long',
  UNREADABLE: 'missing, not a regular file, or larger than 50 MB',
  UNSUPPORTED_TYPE: 'file type not allowed (PNG, JPEG, WebM, ZIP and text are)',
  INVALID_PATH: 'outside the workspace of the run',
  EMPTY: 'the file is empty',
  STORAGE_ERROR: 'it could not be written to the storage',
};
export const skipReason = (code: string): string => SKIP_REASONS[code] ?? 'unknown reason';

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const VIEWABLE: ReadonlySet<ArtifactType> = new Set(['screenshot', 'video', 'text']);

/** Can be shown in the viewer; traces and archives are download only. */
export const isViewable = (artifact: EvidenceArtifact): boolean => artifact.available && !artifact.restricted && VIEWABLE.has(artifact.type);

export function unavailableText(artifact: EvidenceArtifact): string | null {
  if (artifact.unavailableReason === 'EXPIRED') return 'Deleted after the retention period.';
  if (artifact.unavailableReason === 'NOT_STORED') return 'Old entry: no file was ever stored.';
  if (artifact.restricted) return 'Only QA engineers, QA leads and admins can download this file.';
  return null;
}

/** Name for screen readers: several artifacts of a run are called "screenshot". */
export const describe = (artifact: EvidenceArtifact): string => (artifact.testTitle ? `${artifact.name} of ${artifact.testTitle}` : artifact.name);

export const STATUS_CLASSES: Record<string, string> = {
  PASSED: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  FAILED: 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-400',
};
export const statusClass = (status: string): string => STATUS_CLASSES[status] ?? 'border-border bg-background text-foreground';
