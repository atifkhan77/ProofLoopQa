import { Loader2 } from 'lucide-react';
import ErrorNotice from '@/components/root-cause/ErrorNotice';
import type { EvidenceArtifact } from '@/lib/api/evidence';
import { describe } from './evidence-format';
import { useArtifactFile } from './use-artifact-file';

interface ArtifactContentProps {
  executionId: string;
  artifact: EvidenceArtifact;
  /** Small preview inside a card. */
  isThumbnail?: boolean;
}

/** Shows an image, video or text file. */
export default function ArtifactContent({ executionId, artifact, isThumbnail = false }: ArtifactContentProps) {
  const file = useArtifactFile(executionId, artifact);
  const label = describe(artifact);

  if (!file) return <Loader2 role="status" aria-label={`Loading ${label}`} className="mx-auto my-8 h-6 w-6 animate-spin text-primary" />;
  if (file.error) return <ErrorNotice message={file.error} />;
  if (file.text !== null) {
    return (
      <pre tabIndex={0} aria-label={label} className="max-h-[70vh] overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-background p-3 font-mono text-xs text-foreground">
        {file.text}
      </pre>
    );
  }
  if (!file.url) return null;
  if (artifact.type === 'video') return <video controls src={file.url} aria-label={label} className="mx-auto max-h-[70vh] max-w-full" />;
  return <img src={file.url} alt={label} className={isThumbnail ? 'h-32 w-full object-contain' : 'mx-auto max-h-[70vh] max-w-full object-contain'} />;
}
