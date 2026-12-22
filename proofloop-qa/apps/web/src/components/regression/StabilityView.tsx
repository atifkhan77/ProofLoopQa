import { useCallback, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Loader2 } from 'lucide-react';
import ErrorAlert from '@/components/risks/ErrorAlert';
import { useLoad } from '@/components/risks/use-load';
import { getApiErrorMessage } from '@/lib/api-error';
import { getStability, type StabilityItem } from '@/lib/api/regression';
import ResultStrip from './ResultStrip';

interface StabilityTableProps<T extends StabilityItem> {
  title: string;
  description: string;
  emptyText: string;
  detailTitle: string;
  rows: T[];
  renderDetail: (row: T) => ReactNode;
}

function StabilityTable<T extends StabilityItem>({ title, description, emptyText, detailTitle, rows, renderDetail }: StabilityTableProps<T>) {
  return (
    <section aria-label={title} className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold text-foreground">
          {title} ({rows.length})
        </h2>
        <p className="text-sm text-sidebar-foreground">{description}</p>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-sidebar-foreground">{emptyText}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-sidebar">
          <table aria-label={title} className="min-w-full divide-y divide-border text-sm text-foreground">
            <thead className="bg-sidebar-accent">
              <tr>
                {['Test case', detailTitle, 'Recent results'].map((label) => (
                  <th key={label} scope="col" className="px-4 py-2 text-left text-xs font-medium text-sidebar-foreground">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="min-w-48 px-4 py-3">
                    <Link to={`/test-cases/${row.id}`} className="underline-offset-4 hover:underline">
                      <span className="font-mono text-xs font-semibold">{row.tcId}</span> {row.title}
                    </Link>
                  </td>
                  <td className="min-w-40 px-4 py-3 text-xs">{renderDetail(row)}</td>
                  <td className="min-w-40 px-4 py-3">
                    <ResultStrip points={row.recent} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const day = (iso: string) => new Date(iso).toLocaleDateString();

export default function StabilityView({ projectId }: { projectId: string }) {
  const load = useCallback(() => getStability(projectId), [projectId]);
  const { data, error } = useLoad(load);

  if (error) return <ErrorAlert message={getApiErrorMessage(error, 'Failed to analyse test stability')} />;
  if (!data) return <Loader2 className="mx-auto my-16 h-8 w-8 animate-spin text-primary" aria-label="Analysing test results" />;

  const { rules } = data;
  return (
    <div className="space-y-8">
      <StabilityTable
        title="Regressions"
        description="Test cases whose latest result is a failure although they passed before."
        emptyText="No test case fails after an earlier pass."
        detailTitle="Failing since"
        rows={data.regressions}
        renderDetail={({ regression }) => (
          <>
            {day(regression.failingSince)}, {regression.consecutiveFailures} failure{regression.consecutiveFailures === 1 ? '' : 's'} in a row
            <div className="text-sidebar-foreground">Last passed {day(regression.lastPassedAt)}</div>
          </>
        )}
      />
      <StabilityTable
        title="Flaky test cases"
        description={`The result changed in at least ${rules.flakyRate * 100}% of consecutive runs, and at least twice, within the last ${rules.window} results.`}
        emptyText={data.measured === 0 ? `Not enough data: a test case needs at least ${rules.minSample} results.` : `None of the ${data.measured} measured test cases is flaky.`}
        detailTitle="Change rate"
        rows={data.flaky}
        renderDetail={({ flakiness }) => (
          <>
            <span className="font-semibold tabular-nums">{Math.round((flakiness.rate ?? 0) * 100)}%</span>
            <div className="text-sidebar-foreground">
              {flakiness.transitions} changes in {flakiness.sample} results
            </div>
          </>
        )}
      />
      <div className="space-y-1 text-xs text-sidebar-foreground">
        <p>
          Measured: {data.measured}. Fewer than {rules.minSample} results, so no rate: {data.tooFewResults}. Without any result: {data.withoutResults}.
        </p>
        <p>
          Includes {data.automationResults} automation result{data.automationResults === 1 ? '' : 's'} from the last {rules.maxAutomationRuns} runs. Only generated scripts can be matched to a test case, by
          their exact file name; tests from a connected repository are not included.
        </p>
        <p>A change of result can also come from a real change in the product, so check the cause before you quarantine a test.</p>
      </div>
    </div>
  );
}
