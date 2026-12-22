import { useState } from 'react';
import ErrorNotice from '@/components/root-cause/ErrorNotice';
import { Button } from '@/components/ui/button';
import type { EvidenceArtifact } from '@/lib/api/evidence';
import ArtifactCard from './ArtifactCard';
import ArtifactViewer from './ArtifactViewer';
import { isViewable } from './evidence-format';
import { useArtifactDownload } from './use-artifact-download';

/** Every image card loads its file, so a large run starts with a part of them. */
const INITIAL_CARDS = 12;

export default function ArtifactGallery({ executionId, artifacts }: { executionId: string; artifacts: EvidenceArtifact[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const { busyId, error, download } = useArtifactDownload(executionId);
  const visible = showAll ? artifacts : artifacts.slice(0, INITIAL_CARDS);
  const trace = artifacts.find((artifact) => artifact.type === 'trace' && artifact.available && !artifact.restricted);

  return (
    <div className="space-y-3">
      {error && <ErrorNotice message={error} />}
      <ul aria-label="Captured files" className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {visible.map((artifact) => (
          <ArtifactCard
            key={artifact.id}
            executionId={executionId}
            artifact={artifact}
            isDownloading={busyId === artifact.id}
            onView={() => setOpenId(artifact.id)}
            onDownload={() => void download(artifact)}
          />
        ))}
      </ul>
      {visible.length < artifacts.length && <Button variant="outline" size="sm" onClick={() => setShowAll(true)}>Show all {artifacts.length} files</Button>}
      {trace && (
        <div className="rounded-lg border border-border bg-background p-3 text-xs text-sidebar-foreground">
          <p>Download the trace, then open it on your computer to step through the test:</p>
          <code className="mt-1 block overflow-x-auto whitespace-nowrap font-mono text-foreground">npx playwright show-trace {trace.fileName}</code>
        </div>
      )}
      <ArtifactViewer
        executionId={executionId}
        artifacts={artifacts.filter(isViewable)}
        openId={openId}
        onOpen={setOpenId}
        onDownload={(artifact) => void download(artifact)}
      />
    </div>
  );
}
