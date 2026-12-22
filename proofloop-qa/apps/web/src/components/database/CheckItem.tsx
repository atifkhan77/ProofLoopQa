import { useState } from 'react';
import { History, Loader2, Pencil, Play, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { DatabaseCheck } from '@/lib/api/database-sentinel';
import { describeExpectation } from './check-display';
import CheckHistory from './CheckHistory';
import StatusBadge from './StatusBadge';

interface CheckItemProps {
  check: DatabaseCheck;
  canEdit: boolean;
  canRun: boolean;
  isRunning: boolean;
  version: number;
  onRun: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export default function CheckItem({ check, canEdit, canRun, isRunning, version, onRun, onEdit, onDelete }: CheckItemProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const { name, description, query, lastRun } = check;

  return (
    <li aria-label={name} className="space-y-3 rounded-lg border border-border bg-background p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="break-words text-sm font-semibold text-foreground">{name}</h3>
            <StatusBadge status={lastRun?.status ?? null} />
          </div>
          {description && <p className="break-words text-sm text-sidebar-foreground">{description}</p>}
          <p className="text-xs text-muted-foreground">Expectation: {describeExpectation(check)}</p>
          {lastRun && <p className="break-words text-sm text-foreground">{lastRun.message}</p>}
        </div>
        <div className="flex flex-wrap gap-1">
          {canEdit && (
            <Button variant="outline" size="sm" onClick={onRun} disabled={!canRun} aria-label={`Run ${name}`}>
              {isRunning ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Play aria-hidden="true" />} Run
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => setIsExpanded(!isExpanded)} aria-expanded={isExpanded} aria-label={`Details of ${name}`}>
            <History aria-hidden="true" /> Details
          </Button>
          {canEdit && (
            <>
              <Button variant="ghost" size="icon-sm" onClick={onEdit} aria-label={`Edit ${name}`}>
                <Pencil aria-hidden="true" />
              </Button>
              <Button variant="ghost" size="icon-sm" onClick={onDelete} aria-label={`Delete ${name}`}>
                <Trash2 aria-hidden="true" />
              </Button>
            </>
          )}
        </div>
      </div>
      {isExpanded && (
        <div className="space-y-3 border-t border-border pt-3">
          <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs text-foreground" tabIndex={0} aria-label={`Query of ${name}`}>
            {query}
          </pre>
          <CheckHistory checkId={check.id} version={version} />
        </div>
      )}
    </li>
  );
}
