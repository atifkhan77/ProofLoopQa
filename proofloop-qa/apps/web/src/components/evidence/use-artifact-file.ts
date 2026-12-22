import { useEffect, useState } from 'react';
import { getApiErrorMessage } from '@/lib/api-error';
import { getArtifactBlob, type EvidenceArtifact } from '@/lib/api/evidence';

interface LoadedFile {
  artifactId: string;
  /** Object URL for images and videos. */
  url: string | null;
  text: string | null;
  error: string | null;
}

/** Loads one file for display. The object URL is revoked when the file changes or is no longer shown. */
export function useArtifactFile(executionId: string, artifact: EvidenceArtifact) {
  const { id, type } = artifact;
  const [file, setFile] = useState<LoadedFile | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    let url: string | null = null;
    const load = async () => {
      try {
        const blob = await getArtifactBlob(executionId, id, abort.signal);
        const text = type === 'text' ? await blob.text() : null;
        if (abort.signal.aborted) return;
        if (text === null) url = URL.createObjectURL(blob);
        setFile({ artifactId: id, url, text, error: null });
      } catch (error) {
        if (!abort.signal.aborted) setFile({ artifactId: id, url: null, text: null, error: getApiErrorMessage(error, 'The file could not be loaded') });
      }
    };
    void load();
    return () => {
      abort.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [executionId, id, type]);

  return file?.artifactId === id ? file : null;
}
