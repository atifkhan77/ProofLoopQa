import { useState } from 'react';
import { Loader2, Play, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { executeSentinelQuery, type SentinelQueryResult } from '@/lib/api/database-sentinel';
import { getApiErrorMessage } from '@/lib/api-error';
import { inputClass, labelClass, panelClass } from './check-display';
import { Notice } from './Notice';
import ResultTable from './ResultTable';

interface QueryConsoleProps {
  environmentId: string | null;
  hasConnection: boolean;
  query: string;
  onQueryChange: (query: string) => void;
  onSaveAsCheck: () => void;
}

export default function QueryConsole({ environmentId, hasConnection, query, onQueryChange, onSaveAsCheck }: QueryConsoleProps) {
  const [isRunning, setIsRunning] = useState(false);
  const [result, setResult] = useState<SentinelQueryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canRun = !!environmentId && hasConnection && !isRunning && query.trim() !== '';

  const run = async () => {
    if (!canRun) return;
    setIsRunning(true);
    setError(null);
    try {
      setResult(await executeSentinelQuery(environmentId, query));
    } catch (err) {
      setResult(null);
      setError(getApiErrorMessage(err, 'Failed to run the query'));
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <div className="space-y-4">
      <section aria-label="SQL console" className={`${panelClass} space-y-3`}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-foreground">SQL Query Console</h2>
          <span className="rounded border border-emerald-600/40 bg-emerald-500/10 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            STRICT READ-ONLY
          </span>
        </div>
        <div>
          <label htmlFor="db-query" className={labelClass}>
            SQL query
          </label>
          <textarea
            id="db-query"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) void run();
            }}
            rows={6}
            spellCheck={false}
            aria-describedby="db-query-hint"
            className={`${inputClass} resize-y font-mono`}
          />
          <p id="db-query-hint" className="mt-1 text-xs text-muted-foreground">
            One SELECT, WITH, TABLE, VALUES or EXPLAIN statement. It runs in a transaction that cannot write, for at most 5 seconds, and shows up to
            100 rows. Ctrl+Enter runs it.
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onSaveAsCheck} disabled={!environmentId || !query.trim()}>
            <Save aria-hidden="true" /> Save as check
          </Button>
          <Button onClick={() => void run()} disabled={!canRun}>
            {isRunning ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Play aria-hidden="true" />} Run Sentinel Query
          </Button>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
      </section>
      {result && <ResultTable result={result} />}
    </div>
  );
}
