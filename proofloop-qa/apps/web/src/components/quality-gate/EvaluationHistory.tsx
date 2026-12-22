import { useCallback, useState } from 'react';
import { Loader2 } from 'lucide-react';
import ErrorAlert from '@/components/risks/ErrorAlert';
import { useLoad } from '@/components/risks/use-load';
import { Button } from '@/components/ui/button';
import { getApiErrorMessage } from '@/lib/api-error';
import { listEvaluations, type SavedEvaluation } from '@/lib/api/quality-gate';
import { formatRate, formatStatus, STATUS_TONE } from './gate-format';

const PAGE_SIZE = 10;
const COLUMNS = ['Release', 'Verdict', 'Pass rate', 'Coverage', 'Evaluated by', 'Date'];
const cell = 'px-4 py-3';

function HistoryRow({ item, onOpen }: { item: SavedEvaluation; onOpen: (id: string) => void }) {
  return (
    <tr>
      <td className={cell}>
        <button type="button" onClick={() => onOpen(item.id)} className="max-w-60 break-words text-left font-medium text-foreground underline underline-offset-4">
          {item.releaseName ?? 'Unnamed evaluation'}
        </button>
      </td>
      <td className={cell}>
        <span className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${STATUS_TONE[item.status]}`}>{formatStatus(item.status)}</span>
      </td>
      <td className={cell}>{formatRate(item.metrics.overallPassRate)}</td>
      <td className={cell}>{formatRate(item.metrics.requirementCoverageRate)}</td>
      <td className={cell}>{item.evaluatedBy ? `${item.evaluatedBy.firstName} ${item.evaluatedBy.lastName}` : 'Deleted user'}</td>
      <td className={`${cell} whitespace-nowrap`}>{new Date(item.createdAt).toLocaleString()}</td>
    </tr>
  );
}

/** Mount with a new `key` after saving, so that the list starts again at the newest record. */
export default function EvaluationHistory({ projectId, onOpen }: { projectId: string; onOpen: (id: string) => void }) {
  const [offset, setOffset] = useState(0);
  const load = useCallback(() => listEvaluations(projectId, { limit: PAGE_SIZE, offset }), [projectId, offset]);
  const { data, error, isLoading } = useLoad(load);

  return (
    <section aria-labelledby="gate-history-title" className="space-y-4">
      <h2 id="gate-history-title" className="text-lg font-bold text-foreground">
        Saved Evaluations
      </h2>
      {error !== null && <ErrorAlert message={getApiErrorMessage(error, 'Failed to load saved evaluations')} />}
      {!data && isLoading && (
        <div role="status" aria-label="Loading saved evaluations" className="flex justify-center p-8">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      )}
      {data?.total === 0 && (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-sidebar-foreground">
          No saved evaluations yet. Save one per release to compare releases over time.
        </p>
      )}
      {data && data.total > 0 && (
        <>
          <div className="overflow-x-auto rounded-xl border border-border bg-sidebar shadow-sm">
            <table aria-label="Saved evaluations" aria-busy={isLoading} className="w-full text-left text-sm text-foreground">
              <thead className="border-b border-border text-xs uppercase tracking-wider text-sidebar-foreground">
                <tr>
                  {COLUMNS.map((column) => (
                    <th key={column} scope="col" className={`${cell} whitespace-nowrap font-semibold`}>
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.items.map((item) => (
                  <HistoryRow key={item.id} item={item} onOpen={onOpen} />
                ))}
              </tbody>
            </table>
          </div>
          {data.total > PAGE_SIZE && (
            <nav aria-label="Saved evaluations pages" className="flex items-center justify-between gap-3 text-sm text-sidebar-foreground">
              <span>
                {offset + 1}–{Math.min(offset + PAGE_SIZE, data.total)} of {data.total}
              </span>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={isLoading || offset === 0} onClick={() => setOffset(offset - PAGE_SIZE)}>
                  Newer
                </Button>
                <Button size="sm" variant="outline" disabled={isLoading || offset + PAGE_SIZE >= data.total} onClick={() => setOffset(offset + PAGE_SIZE)}>
                  Older
                </Button>
              </div>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
