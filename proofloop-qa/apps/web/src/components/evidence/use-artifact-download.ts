import { useState } from 'react';
import { getApiErrorMessage } from '@/lib/api-error';
import { getArtifactBlob, type EvidenceArtifact } from '@/lib/api/evidence';

function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export function useArtifactDownload(executionId: string) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const download = async (artifact: EvidenceArtifact) => {
    setBusyId(artifact.id);
    setError(null);
    try {
      saveBlob(await getArtifactBlob(executionId, artifact.id), artifact.fileName ?? artifact.id);
    } catch (err) {
      setError(getApiErrorMessage(err, 'The download failed. Please try again.'));
    } finally {
      setBusyId(null);
    }
  };

  return { busyId, error, download };
}
