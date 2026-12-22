import { useCallback } from 'react';
import { Loader2 } from 'lucide-react';
import { Link } from 'react-router';
import { formatDateTime } from '@/components/defects/defect-format';
import { useLoad } from '@/components/risks/use-load';
import ErrorNotice from '@/components/root-cause/ErrorNotice';
import { getApiErrorMessage } from '@/lib/api-error';
import { getExecutionEvidence, type ExecutionEvidenceDetail } from '@/lib/api/evidence';
import ArtifactGallery from './ArtifactGallery';
import { SecretsNotice, SkippedFiles } from './EvidenceNotices';
import { statusClass } from './evidence-format';

function emptyText({ status }: ExecutionEvidenceDetail): string {
  if (status === 'PENDING' || status === 'RUNNING') return 'The run has not finished yet. Files are collected when it ends.';
  return 'No files were captured for this run. Screenshots, videos and traces are kept when a test fails.';
}

function RunSummary({ evidence }: { evidence: ExecutionEvidenceDetail }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
      <div className="min-w-0">
        <h2 className="break-words text-lg font-bold text-foreground">{evidence.runId} of {evidence.projectName}</h2>
        <p className="text-xs text-sidebar-foreground">
          {evidence.environmentName} · {evidence.trigger} · {formatDateTime(evidence.createdAt)}
        </p>
      </div>
      <div className="text-right">
        <span className={`rounded border px-2 py-0.5 text-xs font-semibold ${statusClass(evidence.status)}`}>{evidence.status}</span>
        <p className="mt-1 text-xs text-sidebar-foreground">
          {evidence.passedCount} passed · {evidence.failedCount} failed · {evidence.skippedCount} skipped
        </p>
      </div>
    </div>
  );
}

function RelatedLinks({ evidence }: { evidence: ExecutionEvidenceDetail }) {
  const linkClass = 'text-sm font-medium text-primary hover:underline';
  return (
    <section aria-label="Related" className="space-y-2 border-t border-border pt-4">
      {evidence.rootCauseHypothesis && (
        <p className="break-words text-sm text-foreground"><span className="font-semibold">Probable cause:</span> {evidence.rootCauseHypothesis}</p>
      )}
      <div className="flex flex-wrap gap-4">
        <Link className={linkClass} to={`/projects/${evidence.projectId}/root-cause`}>Root cause analysis</Link>
        <Link className={linkClass} to={`/projects/${evidence.projectId}/defects`}>Defects</Link>
        <Link className={linkClass} to={`/projects/${evidence.projectId}/automation`}>Automation runs</Link>
      </div>
    </section>
  );
}

/** Files, console log and links of one run. */
export default function RunEvidence({ executionId, version }: { executionId: string; version: number }) {
  const { data: evidence, error } = useLoad(useCallback(() => getExecutionEvidence(executionId), [executionId]), version);

  if (error) return <ErrorNotice message={getApiErrorMessage(error, 'Failed to load the evidence of this run')} />;
  if (!evidence) return <Loader2 role="status" aria-label="Loading evidence" className="mx-auto my-16 h-6 w-6 animate-spin text-primary" />;

  return (
    <div className="space-y-5">
      <RunSummary evidence={evidence} />
      <section aria-label="Captured evidence" className="space-y-3">
        <h3 className="text-sm font-semibold text-foreground">Captured files ({evidence.artifacts.length})</h3>
        <SecretsNotice evidence={evidence} />
        {evidence.artifacts.length > 0 ? (
          <ArtifactGallery executionId={evidence.executionId} artifacts={evidence.artifacts} />
        ) : (
          <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-sidebar-foreground">{emptyText(evidence)}</p>
        )}
        <SkippedFiles evidence={evidence} />
      </section>
      <section aria-label="Console log" className="space-y-2">
        <h3 className="text-sm font-semibold text-foreground">Console log</h3>
        {evidence.logs ? (
          <pre tabIndex={0} aria-label="Console output" className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-background p-3 font-mono text-xs text-foreground">
            {evidence.logs}
          </pre>
        ) : (
          <p className="text-sm text-sidebar-foreground">No console log was stored for this run.</p>
        )}
      </section>
      <RelatedLinks evidence={evidence} />
    </div>
  );
}
