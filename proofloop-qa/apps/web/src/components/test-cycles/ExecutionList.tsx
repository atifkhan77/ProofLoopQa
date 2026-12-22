import { useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ExecutionStatus, TestExecution } from '@/lib/api/test-cycles';
import { RESULT_DISPLAY, RESULT_ORDER } from './cycle-display';

const MAX_BULK = 200; // MAX_BULK_RESULTS in apps/api/src/validations/test-cycle.validation.ts

interface ExecutionListProps {
  executions: TestExecution[];
  openId: string | null;
  canRecord: boolean;
  isBusy: boolean;
  onOpen: (id: string) => void;
  /** Resolves to true when the results were saved. */
  onBulkRecord: (executions: TestExecution[], status: ExecutionStatus) => Promise<boolean>;
}

export default function ExecutionList({ executions, openId, canRecord, isBusy, onOpen, onBulkRecord }: ExecutionListProps) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<ExecutionStatus | 'ALL'>('ALL');
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [bulkStatus, setBulkStatus] = useState<ExecutionStatus>('PASSED');

  const text = query.trim().toLowerCase();
  const visible = executions.filter(
    (execution) =>
      (status === 'ALL' || execution.status === status) && `${execution.testCase.tcId} ${execution.testCase.title}`.toLowerCase().includes(text),
  );
  // Only what is on screen: a hidden row must not get a result nobody saw.
  const chosen = visible.filter(({ id }) => checked.has(id));
  const index = executions.findIndex(({ id }) => id === openId);

  const toggle = (id: string, isChecked: boolean) => {
    const next = new Set(checked);
    if (isChecked) next.add(id);
    else next.delete(id);
    setChecked(next);
  };
  const applyBulk = async () => {
    if (await onBulkRecord(chosen, bulkStatus)) setChecked(new Set());
  };

  return (
    <section aria-label="Test cases in this cycle" className="w-full lg:w-80 shrink-0 space-y-3 rounded-xl border border-border bg-sidebar p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-bold uppercase tracking-wider text-sidebar-foreground">Test Cases ({executions.length})</h2>
        <div className="flex gap-1">
          <Button size="icon-xs" variant="ghost" aria-label="Previous test case" disabled={index <= 0} onClick={() => onOpen(executions[index - 1].id)}>
            <ChevronLeft aria-hidden="true" />
          </Button>
          <Button size="icon-xs" variant="ghost" aria-label="Next test case" disabled={index >= executions.length - 1} onClick={() => onOpen(executions[index + 1].id)}>
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-sidebar-foreground" aria-hidden="true" />
          <input
            type="search"
            aria-label="Search test cases"
            placeholder="Search..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="w-full rounded-md border border-border bg-sidebar py-1.5 pl-8 pr-2 text-xs text-foreground placeholder:text-sidebar-foreground focus:border-primary focus:outline-none"
          />
        </div>
        <select
          aria-label="Filter by result"
          value={status}
          onChange={(event) => setStatus(event.target.value as ExecutionStatus | 'ALL')}
          className="rounded-md border border-border bg-sidebar px-2 text-xs text-foreground"
        >
          <option value="ALL">All results</option>
          {RESULT_ORDER.map((item) => (
            <option key={item} value={item}>
              {RESULT_DISPLAY[item].label}
            </option>
          ))}
        </select>
      </div>

      {canRecord && visible.length > 0 && (
        <div role="group" aria-label="Bulk result" className="flex flex-wrap items-center gap-2 text-xs text-foreground">
          <label className="inline-flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={chosen.length === visible.length}
              onChange={(event) => setChecked(new Set(event.target.checked ? visible.map(({ id }) => id) : []))}
            />
            All shown
          </label>
          {chosen.length > 0 && (
            <>
              <select
                aria-label="Result for the selected test cases"
                value={bulkStatus}
                onChange={(event) => setBulkStatus(event.target.value as ExecutionStatus)}
                className="rounded-md border border-border bg-sidebar px-1.5 py-1"
              >
                {RESULT_ORDER.map((item) => (
                  <option key={item} value={item}>
                    {RESULT_DISPLAY[item].label}
                  </option>
                ))}
              </select>
              <Button size="xs" disabled={isBusy || chosen.length > MAX_BULK} onClick={() => void applyBulk()}>
                Apply to {chosen.length}
              </Button>
              {chosen.length > MAX_BULK && <span role="alert">Select at most {MAX_BULK}.</span>}
            </>
          )}
        </div>
      )}

      {visible.length === 0 ? (
        <p className="py-8 text-center text-xs text-sidebar-foreground">{executions.length === 0 ? 'This cycle has no test cases.' : 'No test cases match.'}</p>
      ) : (
        <ul className="max-h-[600px] space-y-1.5 overflow-y-auto pr-1">
          {visible.map((execution) => (
            <ExecutionItem
              key={execution.id}
              execution={execution}
              isOpen={execution.id === openId}
              isChecked={canRecord ? checked.has(execution.id) : null}
              onOpen={() => onOpen(execution.id)}
              onCheck={(isChecked) => toggle(execution.id, isChecked)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

interface ExecutionItemProps {
  execution: TestExecution;
  isOpen: boolean;
  /** null = no checkbox. */
  isChecked: boolean | null;
  onOpen: () => void;
  onCheck: (isChecked: boolean) => void;
}

function ExecutionItem({ execution: { status, testCase, defects = [] }, isOpen, isChecked, onOpen, onCheck }: ExecutionItemProps) {
  const { Icon, icon, label } = RESULT_DISPLAY[status];
  return (
    <li className={`flex items-start gap-2 rounded-lg border p-2.5 text-xs ${isOpen ? 'border-primary bg-primary/10' : 'border-border hover:bg-sidebar-accent/50'}`}>
      {isChecked !== null && (
        <input type="checkbox" aria-label={`Select ${testCase.tcId}`} checked={isChecked} onChange={(event) => onCheck(event.target.checked)} className="mt-0.5" />
      )}
      <button type="button" aria-current={isOpen} onClick={onOpen} className="min-w-0 flex-1 text-left">
        <span className="mb-1 flex items-center justify-between gap-1">
          <span className="flex min-w-0 items-center gap-1.5">
            <Icon className={`h-3.5 w-3.5 shrink-0 ${icon}`} aria-label={label} />
            <span className="font-mono font-bold text-foreground">{testCase.tcId}</span>
          </span>
          <span className="shrink-0 text-[11px] text-sidebar-foreground">
            {defects.length > 0 && `${defects.length} bug${defects.length > 1 ? 's' : ''} · `}
            {testCase.priority}
          </span>
        </span>
        <span className="block truncate font-medium text-foreground">{testCase.title}</span>
      </button>
    </li>
  );
}
