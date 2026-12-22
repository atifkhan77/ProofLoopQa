import { Link } from 'react-router';
import { Lightbulb } from 'lucide-react';
import type { DesignHint, ProjectHints } from '@/lib/api/test-cases';
import { plural } from './labels';

const HintList = ({ hints }: { hints: DesignHint[] }) => (
  <ul className="list-disc space-y-1 pl-5 text-sm text-sidebar-foreground">
    {hints.map((hint) => <li key={hint.rule}>{hint.message}</li>)}
  </ul>
);

/** Collapsed overview for the list page. */
export function ProjectDesignHints({ report }: { report: ProjectHints }) {
  if (!report.results.length) return null;
  return (
    <details className="rounded-lg border border-border bg-sidebar p-3">
      <summary className="cursor-pointer text-sm font-medium text-foreground">
        Design hints for {report.results.length} of {plural(report.analyzed, 'test case')}
      </summary>
      <ul className="mt-3 max-h-80 space-y-3 overflow-y-auto">
        {report.results.map(({ testCaseId, tcId, title, hints }) => (
          <li key={testCaseId}>
            <Link to={`/test-cases/${testCaseId}`} className="text-sm font-medium text-primary hover:underline">{tcId}: {title}</Link>
            <HintList hints={hints} />
          </li>
        ))}
      </ul>
    </details>
  );
}

export function TestCaseDesignHints({ hints }: { hints: DesignHint[] }) {
  if (!hints.length) return null;
  return (
    <section aria-labelledby="design-hints" className="rounded-xl border border-border bg-sidebar/50 p-4">
      <h2 id="design-hints" className="mb-2 flex items-center gap-2 text-sm font-semibold text-foreground">
        <Lightbulb className="h-4 w-4" aria-hidden="true" /> Design hints
      </h2>
      <HintList hints={hints} />
    </section>
  );
}
