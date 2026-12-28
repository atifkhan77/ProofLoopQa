import { useCallback, useState } from 'react';
import { Link } from 'react-router';
import { Loader2 } from 'lucide-react';
import ManageDefectModal from '@/components/defects/ManageDefectModal';
import { useLoad } from '@/components/risks/use-load';
import { getApiErrorMessage } from '@/lib/api-error';
import type { Defect } from '@/lib/api/defects';
import { getFailureClusters, type FailureCluster } from '@/lib/api/root-cause';
import ClusterCard from './ClusterCard';
import { draftDefect } from './defect-draft';
import ErrorNotice from './ErrorNotice';
import { count } from './labels';
import type { Target } from './TargetReport';

const WINDOWS = [20, 50, 100];

interface ClustersViewProps {
  projectId: string;
  canReport: boolean;
  onOpenRun: (target: Target) => void;
}

export default function ClustersView({ projectId, canReport, onOpenRun }: ClustersViewProps) {
  const [runs, setRuns] = useState(50);
  const [reported, setReported] = useState<FailureCluster | null>(null);
  const [created, setCreated] = useState<Defect | null>(null);
  const { data, error, isLoading } = useLoad(useCallback(() => getFailureClusters(projectId, runs), [projectId, runs]));

  return (
    <section aria-labelledby="clusters-title" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="clusters-title" className="text-base font-semibold text-foreground">Failure patterns</h2>
          <p className="text-sm text-sidebar-foreground">Failures with the same error, apart from numbers, ids, paths and timings.</p>
        </div>
        <label className="text-sm text-foreground">
          Finished runs to look at{' '}
          <select value={runs} onChange={(event) => setRuns(Number(event.target.value))} className="ml-1 rounded-md border border-border bg-background px-2 py-1.5 text-sm">
            {WINDOWS.map((size) => <option key={size} value={size}>Newest {size}</option>)}
          </select>
        </label>
      </div>

      {created && (
        <p role="status" className="rounded-lg border border-green-500/40 bg-green-500/10 p-3 text-sm text-foreground">
          Created{' '}
          <Link to={`/projects/${projectId}/defects?defect=${created.id}`} className="font-semibold underline">{created.bugId}</Link>.
        </p>
      )}

      {error ? (
        <ErrorNotice message={getApiErrorMessage(error, 'Failed to load failure patterns')} />
      ) : isLoading || !data ? (
        <Loader2 role="status" aria-label="Loading failure patterns" className="mx-auto my-10 h-6 w-6 animate-spin text-primary" />
      ) : data.clusters.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-sidebar-foreground">
          {data.analysedRuns === 0 ? 'No finished automation runs in this project yet.' : `No failures in the newest ${count(data.analysedRuns, 'finished run')}.`}
        </p>
      ) : (
        <>
          <p className="text-sm text-sidebar-foreground">
            {count(data.totalClusters, 'pattern')} in {data.failedRuns} failed of {count(data.analysedRuns, 'finished run')}.
            {data.totalClusters > data.clusters.length && ` Showing the ${data.clusters.length} most frequent.`}
          </p>
          <ul className="space-y-4">
            {data.clusters.map((cluster) => (
              <ClusterCard key={cluster.signature} cluster={cluster} onOpenRun={onOpenRun} onReport={canReport ? () => setReported(cluster) : undefined} />
            ))}
          </ul>
        </>
      )}

      <ManageDefectModal
        projectId={projectId}
        isOpen={reported !== null}
        initialValues={reported ? draftDefect(reported) : undefined}
        onClose={() => setReported(null)}
        onSuccess={setCreated}
      />
    </section>
  );
}
