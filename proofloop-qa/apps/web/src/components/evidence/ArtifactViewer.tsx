import type { KeyboardEvent } from 'react';
import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { useReturnFocus } from '@/components/defects/use-return-focus';
import { Button } from '@/components/ui/button';
import type { EvidenceArtifact } from '@/lib/api/evidence';
import ArtifactContent from './ArtifactContent';
import { describe, formatBytes, TYPE_LABELS } from './evidence-format';

interface ArtifactViewerProps {
  executionId: string;
  /** Files that can be shown, in gallery order. */
  artifacts: EvidenceArtifact[];
  openId: string | null;
  onOpen: (id: string | null) => void;
  onDownload: (artifact: EvidenceArtifact) => void;
}

/** Dialog for images, videos and text. Left and right arrow keys move between the files. */
export default function ArtifactViewer({ executionId, artifacts, openId, onOpen, onDownload }: ArtifactViewerProps) {
  const focus = useReturnFocus();
  const index = artifacts.findIndex((artifact) => artifact.id === openId);
  const artifact = artifacts[index];
  const previous = artifacts[index - 1];
  const next = artifacts[index + 1];

  const handleKeys = (event: KeyboardEvent) => {
    // In the video player the arrow keys seek; in text they scroll.
    if (event.target instanceof HTMLVideoElement || event.target instanceof HTMLPreElement) return;
    if (event.key === 'ArrowLeft' && previous) onOpen(previous.id);
    if (event.key === 'ArrowRight' && next) onOpen(next.id);
  };

  return (
    <Dialog.Root open={!!artifact} onOpenChange={(open) => !open && onOpen(null)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content
          {...focus}
          onKeyDown={handleKeys}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[95vh] w-[calc(100%-2rem)] max-w-5xl -translate-x-1/2 -translate-y-1/2 flex-col gap-3 overflow-y-auto rounded-lg border border-border bg-card p-4 text-card-foreground shadow-lg"
        >
          {artifact && (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Dialog.Title className="break-words text-base font-semibold">{describe(artifact)}</Dialog.Title>
                  <Dialog.Description className="text-xs text-muted-foreground">
                    {TYPE_LABELS[artifact.type]} · {formatBytes(artifact.sizeBytes ?? 0)} · File {index + 1} of {artifacts.length}
                  </Dialog.Description>
                </div>
                <Dialog.Close asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="Close viewer"><X aria-hidden="true" /></Button>
                </Dialog.Close>
              </div>
              <ArtifactContent key={artifact.id} executionId={executionId} artifact={artifact} />
              <div className="flex flex-wrap items-center justify-between gap-2">
                {/* aria-disabled keeps the focus: a disabled button would drop it at the first and last file. */}
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" aria-disabled={!previous} className="aria-disabled:opacity-50" onClick={() => previous && onOpen(previous.id)}>
                    <ChevronLeft aria-hidden="true" /> Previous file
                  </Button>
                  <Button variant="outline" size="sm" aria-disabled={!next} className="aria-disabled:opacity-50" onClick={() => next && onOpen(next.id)}>
                    Next file <ChevronRight aria-hidden="true" />
                  </Button>
                </div>
                <Button variant="outline" size="sm" onClick={() => onDownload(artifact)}><Download aria-hidden="true" /> Download file</Button>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
