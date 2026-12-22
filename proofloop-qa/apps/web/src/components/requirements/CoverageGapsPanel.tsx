import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Loader2 } from 'lucide-react';
import { getCoverageGaps, type CoverageGaps } from '@/lib/api/traceability';
import { getApiErrorMessage } from '@/lib/api-error';
import { ErrorAlert } from './ModalShell';
import { Pill } from './Pill';
import { ResultLabel } from './ResultLabel';
import { PRIORITY_BADGE } from './styles';

/** Requirements without tests and test cases without a requirement. */
export default function CoverageGapsPanel({ projectId }: { projectId: string }) {
  const [gaps, setGaps] = useState<CoverageGaps | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isCurrent = true;
    getCoverageGaps(projectId)
      .then((data) => isCurrent && setGaps(data))
      .catch((err: unknown) => isCurrent && setError(getApiErrorMessage(err, 'Failed to load the coverage gaps')));
    return () => {
      isCurrent = false;
    };
  }, [projectId]);

  if (error) return <ErrorAlert message={error} />;
  if (!gaps) {
    return (
      <div className="flex h-40 items-center justify-center" role="status" aria-label="Loading coverage gaps">
        <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
      </div>
    );
  }

  const { requirementsWithoutTests: untested, testCasesWithoutRequirement: standalone } = gaps;
  return (
    <div className="space-y-6">
      <p className="text-sm text-foreground">
        {gaps.coveragePercent === null
          ? 'Coverage cannot be calculated: the project has no requirements.'
          : `${gaps.coveragePercent}% of ${gaps.totalRequirements} requirement(s) have at least one linked test case.`}
      </p>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <GapList title={`Requirements without test cases (${untested.length})`} empty={gaps.totalRequirements === 0 ? 'No requirements yet.' : 'Every requirement has a test case.'}>
          {untested.map((req) => (
            <li key={req.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="min-w-0 truncate text-sidebar-foreground" title={req.title}>
                <Link to={`/modules/${req.module.id}/requirements`} className="font-semibold text-primary hover:underline">{req.reqId}</Link> {req.title}
              </span>
              <Pill tone={PRIORITY_BADGE[req.priority]}>{req.priority}</Pill>
            </li>
          ))}
        </GapList>
        <GapList title={`Test cases without a requirement (${standalone.length})`} empty="Every test case is linked to a requirement.">
          {standalone.map((tc) => (
            <li key={tc.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="min-w-0 truncate text-sidebar-foreground" title={tc.title}>
                <Link to={`/test-cases/${tc.id}`} className="font-semibold text-primary hover:underline">{tc.tcId}</Link> {tc.title}
              </span>
              <ResultLabel result={tc.latestResult} />
            </li>
          ))}
        </GapList>
      </div>
    </div>
  );
}

function GapList({ title, empty, children }: { title: string; empty: string; children: ReactNode[] }) {
  return (
    <section aria-label={title} className="rounded-xl border border-border bg-sidebar shadow-sm">
      <h2 className="border-b border-border px-4 py-3 text-sm font-semibold text-foreground">{title}</h2>
      {children.length === 0 ? <p className="px-4 py-6 text-sm text-sidebar-foreground">{empty}</p> : <ul className="divide-y divide-border">{children}</ul>}
    </section>
  );
}
