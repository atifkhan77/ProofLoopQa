import { CheckCircle2, XCircle } from 'lucide-react';
import type { AssertionResult } from '@/lib/api/api-intelligence';

/** Every rule of a run with its own outcome. */
export default function AssertionResults({ results }: { results: AssertionResult[] }) {
  const passed = results.filter((r) => r.passed).length;
  return (
    <section aria-label="Assertion results">
      <h4 className="mb-2 text-xs font-semibold text-foreground">
        Assertions: {passed} of {results.length} passed
      </h4>
      <ul className="space-y-1">
        {results.map((r, i) => (
          <li key={i} className="flex items-start gap-2 rounded border border-border bg-background p-2 text-xs">
            {r.passed ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-green-500" role="img" aria-label="Passed" />
            ) : (
              <XCircle className="h-4 w-4 shrink-0 text-red-500" role="img" aria-label="Failed" />
            )}
            <span className="min-w-0 break-words">
              <span className="font-bold text-foreground">{r.target}</span>{' '}
              <span className="text-sidebar-foreground">
                expected {r.expected}, got {r.actual}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
