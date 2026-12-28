import { Archive, Camera, Download, Eye, FileText, Film, Loader2, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ArtifactType, EvidenceArtifact } from '@/lib/api/evidence';
import ArtifactContent from './ArtifactContent';
import { describe, formatBytes, isViewable, TYPE_LABELS, unavailableText } from './evidence-format';

const ICONS: Partial<Record<ArtifactType, LucideIcon>> = { screenshot: Camera, video: Film, trace: Archive, archive: Archive };

interface ArtifactCardProps {
  executionId: string;
  artifact: EvidenceArtifact;
  isDownloading: boolean;
  onView: () => void;
  onDownload: () => void;
}

export default function ArtifactCard({ executionId, artifact, isDownloading, onView, onDownload }: ArtifactCardProps) {
  const Icon = ICONS[artifact.type] ?? FileText;
  const label = describe(artifact);
  const unavailable = unavailableText(artifact);
  const canView = isViewable(artifact);

  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-background p-3">
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0">
          <h4 className="truncate text-sm font-semibold text-foreground" title={artifact.name}>{artifact.name}</h4>
          <p className="text-xs text-sidebar-foreground">
            {TYPE_LABELS[artifact.type]}
            {artifact.sizeBytes !== null && ` · ${formatBytes(artifact.sizeBytes)}`}
          </p>
          {artifact.testTitle && <p className="break-words text-xs text-sidebar-foreground">Test: {artifact.testTitle}</p>}
        </div>
      </div>
      {canView && artifact.type === 'screenshot' && <ArtifactContent executionId={executionId} artifact={artifact} isThumbnail />}
      {unavailable ? (
        <p className="text-xs text-sidebar-foreground">{unavailable}</p>
      ) : (
        <div className="mt-auto flex flex-wrap gap-2">
          {canView && (
            <Button variant="outline" size="sm" onClick={onView} aria-label={`View ${label}`}><Eye aria-hidden="true" /> View</Button>
          )}
          <Button variant="outline" size="sm" onClick={onDownload} disabled={isDownloading} aria-label={`Download ${label}`}>
            {isDownloading ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />} Download
          </Button>
        </div>
      )}
    </li>
  );
}
