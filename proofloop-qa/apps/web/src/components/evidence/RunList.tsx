import { Loader2 } from 'lucide-react';
import { formatDateTime } from '@/components/defects/defect-format';
import { Button } from '@/components/ui/button';
import type { EvidencePage, ExecutionEvidenceItem } from '@/lib/api/evidence';
import { statusClass } from './evidence-format';

const fileCount = (count: number) => (count === 0 ? 'No files' : count === 1 ? '1 file' : `${count} files`);

function RunButton({ run, isSelected, onSelect }: { run: ExecutionEvidenceItem; isSelected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      aria-current={isSelected}
      onClick={onSelect}
      className={`w-full border-l-4 p-3 text-left hover:bg-sidebar-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary ${
        isSelected ? 'border-primary bg-sidebar-accent' : 'border-transparent'
      }`}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="font-mono text-sm font-semibold text-foreground">{run.runId}</span>
        <span className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${statusClass(run.status)}`}>{run.status}</span>
      </span>
      <span className="mt-1 block truncate text-xs text-sidebar-foreground">{run.projectName} · {run.environmentName}</span>
      <span className="mt-0.5 flex justify-between gap-2 text-xs text-sidebar-foreground">
        <span>{formatDateTime(run.createdAt)}</span>
        <span>{fileCount(run.artifacts.length)}</span>
      </span>
    </button>
  );
}

interface RunListProps {
  page: EvidencePage | null;
  pageNumber: number;
  pageSize: number;
  isLoading: boolean;
  hasFilters: boolean;
  selectedId: string | null;
  onSelect: (executionId: string) => void;
  onPage: (page: number) => void;
}

export default function RunList({ page, pageNumber, pageSize, isLoading, hasFilters, selectedId, onSelect, onPage }: RunListProps) {
  const pages = Math.max(1, Math.ceil((page?.total ?? 0) / pageSize));
  return (
    <section aria-label="Runs" aria-busy={isLoading} className="overflow-hidden rounded-xl border border-border bg-sidebar">
      <h2 className="border-b border-border p-3 text-sm font-semibold text-foreground">Execution runs ({page?.total ?? 0})</h2>
      {!page && isLoading && <Loader2 role="status" aria-label="Loading runs" className="mx-auto my-10 h-6 w-6 animate-spin text-primary" />}
      {page?.total === 0 && (
        <p className="p-8 text-center text-sm text-sidebar-foreground">
          {hasFilters ? 'No runs match these filters.' : 'No automation runs in this project yet.'}
        </p>
      )}
      {!!page?.items.length && (
        <ul className="max-h-96 divide-y divide-border overflow-y-auto lg:max-h-[40rem]">
          {page.items.map((run) => (
            <li key={run.id}><RunButton run={run} isSelected={run.id === selectedId} onSelect={() => onSelect(run.id)} /></li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <nav aria-label="Run pages" className="flex items-center justify-between border-t border-border p-3 text-sm text-sidebar-foreground">
          <Button size="sm" variant="outline" disabled={pageNumber === 1 || isLoading} onClick={() => onPage(pageNumber - 1)}>Previous</Button>
          <span aria-live="polite">Page {pageNumber} of {pages}</span>
          <Button size="sm" variant="outline" disabled={pageNumber >= pages || isLoading} onClick={() => onPage(pageNumber + 1)}>Next</Button>
        </nav>
      )}
    </section>
  );
}
