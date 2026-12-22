import { EXTENSIONS, parseManifest, type ArtifactType, type ParsedManifest, type StoredArtifact } from '@proofloop/evidence-engine';
import type { Role } from '@proofloop/prisma';

/** Traces hold request headers and storage state of the tested app: only people who can run tests get them. */
const RESTRICTED_TYPES: ReadonlySet<ArtifactType> = new Set(['trace', 'archive']);
const WRITERS: ReadonlySet<Role> = new Set<Role>(['ADMIN', 'QA_LEAD', 'QA_ENGINEER']);

/** Shown in the page by the browser; everything else is only ever saved to disk. */
const INLINE_TYPES: ReadonlySet<ArtifactType> = new Set(['screenshot', 'video']);

export const canDownload = (role: Role, type: ArtifactType): boolean => !RESTRICTED_TYPES.has(type) || WRITERS.has(role);
export const isInline = (type: ArtifactType): boolean => INLINE_TYPES.has(type);

export interface ArtifactView {
  id: string;
  name: string;
  type: string;
  /** API path of the file; null when there is no file to load. */
  url: string | null;
  sizeBytes: number | null;
  contentType: string | null;
  sha256: string | null;
  testTitle: string | null;
  fileName: string | null;
  available: boolean;
  unavailableReason: 'NOT_STORED' | 'EXPIRED' | null;
  /** The caller's role may not download this type. */
  restricted: boolean;
}

/** Built from server-side values only, so it is safe in a header and on every file system. */
export const downloadName = (runId: string, artifact: Pick<StoredArtifact, 'id' | 'type' | 'contentType'>): string =>
  `${runId.replace(/[^A-Za-z0-9-]/g, '_')}-${artifact.type}-${artifact.id.slice(0, 8)}.${EXTENSIONS[artifact.contentType]}`;

function storedView(run: { id: string; runId: string }, artifact: StoredArtifact, removedAt: string | null, role: Role): ArtifactView {
  const { id, name, type, contentType, sizeBytes, sha256, testTitle } = artifact;
  return {
    id, name, type, contentType, sizeBytes, sha256, testTitle,
    url: removedAt ? null : `/automation/executions/${run.id}/artifacts/${id}`,
    fileName: downloadName(run.runId, artifact),
    available: removedAt === null,
    unavailableReason: removedAt ? 'EXPIRED' : null,
    restricted: !canDownload(role, type),
  };
}

const legacyView = (entry: ParsedManifest['legacy'][number]): ArtifactView => ({
  ...entry,
  url: null, sizeBytes: null, contentType: null, sha256: null, testTitle: null, fileName: null,
  available: false,
  unavailableReason: 'NOT_STORED',
  restricted: false,
});

/** The evidence fields of a response, from whatever AutomationExecution.artifacts holds. */
export function evidenceView(run: { id: string; runId: string; artifacts: unknown }, role: Role) {
  const manifest = parseManifest(run.artifacts);
  return {
    artifacts: [...manifest.items.map((item) => storedView(run, item, manifest.removedAt, role)), ...manifest.legacy.map(legacyView)],
    skippedArtifacts: manifest.skipped,
    skippedArtifactCount: manifest.skippedCount,
    secretsInRun: manifest.secretsInRun,
    artifactsRemovedAt: manifest.removedAt,
  };
}
