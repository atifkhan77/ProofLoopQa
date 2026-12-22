import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { STATUS_LABELS } from '@/components/defects/defect-format';
import { Button } from '@/components/ui/button';
import { getSyncDefects, syncDefectToJira, syncProjectFromJira, type SyncDefect, type SyncResult } from '@/lib/api/integrations';
import { getApiErrorMessage } from '@/lib/api-error';
import Notice, { type NoticeContent } from './Notice';
import { describeDefectSync, summarizeSync } from './sync-messages';

const PAGE_SIZE = 10;

interface JiraSyncPanelProps {
  projectId: string;
  /** Jira is configured and enabled. */
  isActive: boolean;
  canSync: boolean;
}

function jiraState(defect: SyncDefect): string {
  if (defect.jiraTicketId) return defect.jiraStatus ?? 'Not read yet';
  if (defect.jiraStatus === 'SYNCING') return 'Issue is being created';
  if (defect.jiraStatus === 'UNCONFIRMED') return 'Not confirmed: check Jira before you create the issue again';
  return 'No issue';
}

interface RowProps {
  defect: SyncDefect;
  canSync: boolean;
  isBusy: boolean;
  onSync: (defect: SyncDefect) => void;
}

function DefectRow({ defect, canSync, isBusy, onSync }: RowProps) {
  const action = defect.jiraTicketId ? 'Sync' : 'Create issue';
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
      <div className="min-w-0 flex-1 basis-60">
        <p className="break-words font-medium text-foreground">{defect.bugId}: {defect.title}</p>
        <p className="text-xs text-sidebar-foreground">
          ProofLoop: {STATUS_LABELS[defect.status]} · Jira: {jiraState(defect)}
          {defect.jiraTicketId && defect.jiraSyncedAt && ` · synced ${new Date(defect.jiraSyncedAt).toLocaleString()}`}
        </p>
      </div>
      {defect.jiraTicketId && !defect.jiraUrl && <span className="text-foreground">{defect.jiraTicketId}</span>}
      {defect.jiraUrl && (
        <a href={defect.jiraUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline">
          {defect.jiraTicketId} <ExternalLink className="h-3.5 w-3.5" aria-label="opens in a new tab" />
        </a>
      )}
      {canSync && (
        <Button size="sm" variant="outline" disabled={isBusy} onClick={() => onSync(defect)} aria-label={`${action}: ${defect.bugId}`}>
          {action}
        </Button>
      )}
    </li>
  );
}

function useSyncDefects(projectId: string, linked: boolean, offset: number) {
  const [page, setPage] = useState<{ items: SyncDefect[]; total: number } | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const requestSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    try {
      const next = await getSyncDefects(projectId, { linked, limit: PAGE_SIZE, offset });
      if (seq !== requestSeq.current) return;
      setPage(next);
      setHasFailed(false);
    } catch {
      if (seq === requestSeq.current) setHasFailed(true);
    }
  }, [projectId, linked, offset]);

  useEffect(() => {
    const seq = requestSeq;
    void load();
    return () => {
      seq.current++; // drops an answer that arrives after a change of page or project
      setPage(null);
    };
  }, [load]);

  return { page, hasFailed, load };
}

/** Manual sync between defects and Jira issues, for one defect or for all linked ones. */
export default function JiraSyncPanel({ projectId, isActive, canSync }: JiraSyncPanelProps) {
  const [linked, setLinked] = useState(true);
  const [offset, setOffset] = useState(0);
  const [applyStatus, setApplyStatus] = useState(false);
  const [notice, setNotice] = useState<NoticeContent | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const { page, hasFailed, load } = useSyncDefects(projectId, linked, offset);
  const isMounted = useRef(true);
  const mayStart = canSync && isActive;

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  const run = async (label: string, work: () => Promise<NoticeContent>) => {
    setProgress(label);
    setNotice(null);
    try {
      setNotice(await work());
    } catch (error) {
      setNotice({ success: false, message: getApiErrorMessage(error, 'The Jira sync failed') });
    }
    await load();
    setProgress(null);
  };

  const syncOne = (defect: SyncDefect) =>
    run(`Synchronizing ${defect.bugId}…`, async () => {
      const result = await syncDefectToJira(projectId, defect.id, applyStatus);
      return { success: true, message: describeDefectSync(defect.bugId, result) };
    });

  const syncAll = () =>
    run('Synchronizing…', async () => {
      const results: SyncResult[] = [];
      let cursor: string | undefined;
      let stoppedReason: string | null = null;
      do {
        const batch = await syncProjectFromJira(projectId, { applyStatus, cursor });
        results.push(...batch.results);
        stoppedReason = batch.stoppedReason;
        cursor = batch.nextCursor ?? undefined;
        setProgress(`Synchronizing… ${results.length} defects checked`);
      } while (cursor && isMounted.current);
      return summarizeSync(results, stoppedReason);
    });

  const show = (nextLinked: boolean) => {
    setLinked(nextLinked);
    setOffset(0);
  };

  return (
    <section aria-labelledby="jira-sync-title" className="space-y-4 rounded-xl border border-border bg-sidebar p-4 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h2 id="jira-sync-title" className="text-lg font-bold text-foreground">Defects and Jira issues</h2>
          <p className="mt-1 text-xs leading-relaxed text-sidebar-foreground">
            Jira categories map to defect statuses: To Do is Open, In Progress is In Progress (In Review is kept), Done is Closed.
          </p>
        </div>
        {canSync && (
          <Button size="sm" disabled={!mayStart || progress !== null} onClick={() => void syncAll()}>
            {progress ? <Loader2 className="animate-spin" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />} Sync all linked defects
          </Button>
        )}
      </div>

      {canSync && (
        <label className="flex items-start gap-2 text-sm text-foreground">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={applyStatus} onChange={(event) => setApplyStatus(event.target.checked)} />
          <span>Update defect statuses from Jira. A status changed here more recently is kept.</span>
        </label>
      )}
      {!isActive && <p className="text-sm text-sidebar-foreground">Configure and enable Jira to synchronize defects.</p>}
      {progress && <p role="status" className="text-sm text-sidebar-foreground">{progress}</p>}
      <Notice notice={notice} />

      <div role="group" aria-label="Show defects" className="flex gap-2">
        <Button size="sm" variant={linked ? 'secondary' : 'ghost'} aria-pressed={linked} onClick={() => show(true)}>With issue</Button>
        <Button size="sm" variant={linked ? 'ghost' : 'secondary'} aria-pressed={!linked} onClick={() => show(false)}>Without issue</Button>
      </div>

      {hasFailed && <p role="alert" className="text-sm text-red-700 dark:text-red-400">The defects could not be loaded.</p>}
      {!page && !hasFailed && <Loader2 className="h-5 w-5 animate-spin text-primary" aria-label="Loading defects" />}
      {page && !hasFailed && page.total === 0 && (
        <p className="text-sm text-sidebar-foreground">{linked ? 'No defect is linked to a Jira issue.' : 'Every active defect has a Jira issue.'}</p>
      )}
      {page && !hasFailed && (
        <ul className="divide-y divide-border">
          {page.items.map((defect) => (
            <DefectRow key={defect.id} defect={defect} canSync={canSync} isBusy={!mayStart || progress !== null} onSync={(item) => void syncOne(item)} />
          ))}
        </ul>
      )}
      {page && page.total > PAGE_SIZE && (
        <div className="flex items-center justify-end gap-3 text-sm text-sidebar-foreground">
          <span>{offset + 1} to {Math.min(offset + PAGE_SIZE, page.total)} of {page.total}</span>
          <Button size="sm" variant="outline" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>Previous</Button>
          <Button size="sm" variant="outline" disabled={offset + PAGE_SIZE >= page.total} onClick={() => setOffset(offset + PAGE_SIZE)}>Next</Button>
        </div>
      )}
    </section>
  );
}
