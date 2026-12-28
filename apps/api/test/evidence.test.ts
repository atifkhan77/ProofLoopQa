import { createManifest, markRemoved, type StoredArtifact } from '@proofloop/evidence-engine';
import { describe, expect, it } from 'vitest';
import { canDownload, downloadName, evidenceView } from '../src/services/evidence/view';
import { listEvidenceQuerySchema } from '../src/validations/evidence.validation';

const RUN_ID = '11111111-1111-4111-8111-111111111111';
const stored = (type: StoredArtifact['type'], contentType: StoredArtifact['contentType']): StoredArtifact => ({
  id: '7c9e6679-7425-40de-944b-e07fc1f90ae7', name: 'evil"\r\nname.html', type, contentType, sizeBytes: 5, sha256: 'a'.repeat(64), testTitle: 'login',
});
const manifest = createManifest({ items: [stored('trace', 'application/zip')], skipped: [{ name: 'big', reason: 'FILE_SIZE_LIMIT' }], skippedCount: 3, secretsInRun: true });
const run = (artifacts: unknown) => ({ id: RUN_ID, runId: 'RUN-001', artifacts });

describe('evidenceView', () => {
  it('evidenceView_storedTrace_isRestrictedForViewersOnly', () => {
    const [viewers] = evidenceView(run(manifest), 'VIEWER').artifacts;
    const [engineers] = evidenceView(run(manifest), 'QA_ENGINEER').artifacts;

    expect(viewers).toMatchObject({ available: true, restricted: true });
    expect(engineers).toMatchObject({ restricted: false, url: `/automation/executions/${RUN_ID}/artifacts/${manifest.items[0].id}` });
  });

  it('evidenceView_skippedFilesAndSecrets_areReported', () => {
    expect(evidenceView(run(manifest), 'ADMIN')).toMatchObject({
      skippedArtifacts: [{ name: 'big', reason: 'FILE_SIZE_LIMIT' }], skippedArtifactCount: 3, secretsInRun: true, artifactsRemovedAt: null,
    });
  });

  it('evidenceView_filesRemovedByRetention_areListedWithoutUrl', () => {
    const [artifact] = evidenceView(run(markRemoved(manifest, new Date())), 'ADMIN').artifacts;
    expect(artifact).toMatchObject({ available: false, unavailableReason: 'EXPIRED', url: null });
  });

  it('evidenceView_legacyRow_neverOffersItsPlaceholderUrl', () => {
    const view = evidenceView(run([{ id: 'art-1', name: 'x.png', type: 'screenshot', url: '/placeholder-evidence.png', sizeBytes: 4096 }]), 'ADMIN');
    expect(view.artifacts).toMatchObject([{ id: 'art-1', type: 'screenshot', available: false, unavailableReason: 'NOT_STORED', url: null, sizeBytes: null }]);
    expect(view.secretsInRun).toBeNull();
  });
});

describe('downloads', () => {
  it('downloadName_hostileArtifactAndRunNames_containsOnlySafeCharacters', () => {
    expect(downloadName('RUN/"..\n1', stored('screenshot', 'image/png'))).toBe('RUN_____1-screenshot-7c9e6679.png');
  });

  it('canDownload_viewer_getsImagesButNoArchives', () => {
    expect(canDownload('VIEWER', 'screenshot')).toBe(true);
    expect(canDownload('VIEWER', 'archive')).toBe(false);
    expect(canDownload('QA_LEAD', 'archive')).toBe(true);
  });
});

describe('listEvidenceQuerySchema', () => {
  it('listEvidenceQuery_empty_keepsThePreviousPageSize', () => {
    expect(listEvidenceQuerySchema.parse({})).toEqual({ limit: 50, offset: 0 });
  });

  it.each([{ status: 'BROKEN' }, { artifact: 'exe' }, { limit: '101' }, { offset: '-1' }])('listEvidenceQuery_%j_isRejected', (query) => {
    expect(listEvidenceQuerySchema.safeParse(query).success).toBe(false);
  });
});
