import { Link } from 'react-router';
import type { TestCaseHistory as History } from '@/lib/api/test-cases';
import { resultClass, upperLabel } from './labels';

const badgeClass = 'inline-flex rounded-sm px-2 py-0.5 text-xs font-medium';
const formatDate = (value: string | null) => (value ? new Date(value).toLocaleString() : 'Not executed');

export default function TestCaseHistory({ history, projectId }: { history: History; projectId: string }) {
  const { executions, totalExecutions, defects } = history;
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <section aria-labelledby="execution-history">
        <h2 id="execution-history" className="mb-3 text-lg font-semibold text-foreground">Execution History</h2>
        {executions.length === 0 ? (
          <p className="text-sm text-sidebar-foreground">Not part of any test cycle yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-sidebar">
            {executions.map(({ id, status, notes, executedAt, executedBy, testCycle }) => (
              <li key={id} className="space-y-1 p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`${badgeClass} ${resultClass(status)}`}>{upperLabel(status)}</span>
                  <Link to={`/test-cycles/${testCycle.id}`} className="font-medium text-primary hover:underline">{testCycle.cycleId}: {testCycle.name}</Link>
                </div>
                <p className="text-xs text-sidebar-foreground">
                  {formatDate(executedAt)}
                  {executedBy && ` by ${executedBy.firstName} ${executedBy.lastName}`}
                </p>
                {notes && <p className="whitespace-pre-wrap text-sidebar-foreground">{notes}</p>}
              </li>
            ))}
          </ul>
        )}
        {totalExecutions > executions.length && (
          <p className="mt-2 text-xs text-sidebar-foreground">Showing the latest {executions.length} of {totalExecutions}.</p>
        )}
      </section>

      <section aria-labelledby="linked-defects">
        <h2 id="linked-defects" className="mb-3 text-lg font-semibold text-foreground">Linked Defects</h2>
        {defects.length === 0 ? (
          <p className="text-sm text-sidebar-foreground">No defects are linked.</p>
        ) : (
          <>
            <ul className="divide-y divide-border rounded-xl border border-border bg-sidebar">
              {defects.map(({ id, bugId, title, severity, status }) => (
                <li key={id} className="p-3 text-sm">
                  <p className="font-medium text-foreground">{bugId}: {title}</p>
                  <p className="text-xs text-sidebar-foreground">{upperLabel(severity)}, {upperLabel(status)}</p>
                </li>
              ))}
            </ul>
            <Link to={`/projects/${projectId}/defects`} className="mt-2 inline-block text-sm text-primary hover:underline">Open project defects</Link>
          </>
        )}
      </section>
    </div>
  );
}
