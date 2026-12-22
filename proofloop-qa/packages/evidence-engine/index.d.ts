import type { Readable } from 'node:stream';

export type ArtifactType = 'screenshot' | 'video' | 'trace' | 'archive' | 'text';
export type ArtifactContentType = 'image/png' | 'image/jpeg' | 'video/webm' | 'application/zip' | 'text/plain';

export declare const EXTENSIONS: Readonly<Record<ArtifactContentType, string>>;
/** Decides what a file is from its bytes alone; null when it is not on the allow list. */
export declare function detectContent(content: Buffer): { type: ArtifactType; contentType: ArtifactContentType } | null;

export type StoredArtifact = {
  id: string;
  name: string;
  type: ArtifactType;
  contentType: ArtifactContentType;
  sizeBytes: number;
  sha256: string;
  /** Test the file belongs to. */
  testTitle: string | null;
};

export type SkippedArtifact = { name: string; reason: string };

/** Value of AutomationExecution.artifacts. */
export type EvidenceManifest = {
  version: number;
  storedCount: number;
  types: ArtifactType[];
  /** Secret variables reached the tests, so images may show them. null = could not be determined. */
  secretsInRun: boolean | null;
  items: StoredArtifact[];
  /** The first skipped files; `skippedCount` counts all of them. */
  skipped: SkippedArtifact[];
  skippedCount: number;
  removedAt?: string;
};

export interface ParsedManifest {
  items: StoredArtifact[];
  /** Entries of old rows. They never had a stored file. */
  legacy: Array<{ id: string; name: string; type: string }>;
  skipped: SkippedArtifact[];
  skippedCount: number;
  secretsInRun: boolean | null;
  /** Set when retention deleted the files. */
  removedAt: string | null;
}

export declare function createManifest(
  parts: Pick<EvidenceManifest, 'items' | 'skipped' | 'skippedCount' | 'secretsInRun'>,
): EvidenceManifest;
export declare function markRemoved<T extends object>(
  manifest: T,
  removedAt: Date,
): T & { storedCount: number; types: ArtifactType[]; removedAt: string };
/** Reads any stored value without throwing; unknown shapes are empty. */
export declare function parseManifest(value: unknown): ParsedManifest;

export declare class EvidenceIntegrityError extends Error {}

/** Where evidence files live. Ids are server-generated UUIDs; no other name reaches the storage. */
export interface EvidenceStore {
  save(executionId: string, artifactId: string, contentType: ArtifactContentType, content: Buffer): Promise<{ sizeBytes: number; sha256: string }>;
  /** Verified content, or null when the file is gone. Throws EvidenceIntegrityError when it was altered. */
  open(executionId: string, artifact: Pick<StoredArtifact, 'id' | 'contentType' | 'sizeBytes' | 'sha256'>): Promise<Readable | null>;
  remove(executionId: string, artifactId: string, contentType: ArtifactContentType): Promise<void>;
  removeExecution(executionId: string): Promise<void>;
  listExecutions(): Promise<Array<{ executionId: string; modifiedAt: Date }>>;
}

export declare class LocalEvidenceStore implements EvidenceStore {
  /** Defaults to evidenceRoot(). */
  constructor(root?: string);
  readonly root: string;
  save: EvidenceStore['save'];
  open: EvidenceStore['open'];
  remove: EvidenceStore['remove'];
  removeExecution: EvidenceStore['removeExecution'];
  listExecutions: EvidenceStore['listExecutions'];
}

/** EVIDENCE_STORAGE_DIR, or <repository>/storage/evidence. */
export declare function evidenceRoot(env?: Record<string, string | undefined>): string;
export declare function isEvidenceId(value: unknown): value is string;
