import { describe, expect, it } from 'vitest';
import { describe as describeArtifact, formatBytes, isViewable, skipReason, unavailableText } from '@/components/evidence/evidence-format';
import type { EvidenceArtifact } from '@/lib/api/evidence';

const artifact = (patch: Partial<EvidenceArtifact>): EvidenceArtifact => ({
  id: '1', name: 'screenshot', type: 'screenshot', url: '/x', sizeBytes: 1, contentType: 'image/png', sha256: null, testTitle: null,
  fileName: 'x.png', available: true, unavailableReason: null, restricted: false, ...patch,
});

describe('evidence format', () => {
  it.each([[0, '0 B'], [1023, '1023 B'], [1536, '1.5 KB'], [5 * 1024 * 1024, '5.0 MB']])('formatBytes_%i_is%s', (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });

  it('isViewable_tracesMissingAndRestrictedFiles_areNot', () => {
    expect(isViewable(artifact({}))).toBe(true);
    expect(isViewable(artifact({ type: 'trace' }))).toBe(false);
    expect(isViewable(artifact({ available: false }))).toBe(false);
    expect(isViewable(artifact({ type: 'video', restricted: true }))).toBe(false);
  });

  it('unavailableText_eachReason_isExplained', () => {
    expect(unavailableText(artifact({}))).toBeNull();
    expect(unavailableText(artifact({ available: false, unavailableReason: 'EXPIRED' }))).toMatch(/retention/);
    expect(unavailableText(artifact({ available: false, unavailableReason: 'NOT_STORED' }))).toMatch(/no file was ever stored/);
    expect(unavailableText(artifact({ restricted: true }))).toMatch(/QA engineers/);
  });

  it('skipReason_unknownCode_doesNotLeakTheCode', () => {
    expect(skipReason('EMPTY')).toBe('the file is empty');
    expect(skipReason('NEW_CODE')).toBe('unknown reason');
  });

  it('describe_severalArtifactsWithOneName_namesTheTest', () => {
    expect(describeArtifact(artifact({ testTitle: 'login' }))).toBe('screenshot of login');
  });
});
