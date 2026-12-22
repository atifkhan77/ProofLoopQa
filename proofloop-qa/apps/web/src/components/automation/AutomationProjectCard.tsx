import { useState } from 'react';
import { Bot, FileCode2, History, Pencil, PlayCircle, Trash2 } from 'lucide-react';
import type { AutomationProject, Environment } from '@/lib/api/automation';
import ExecutionHistory from './ExecutionHistory';

interface AutomationProjectCardProps {
  project: AutomationProject;
  environments: Environment[];
  canManage: boolean;
  canDelete: boolean;
  reloadKey: number;
  onScripts: () => void;
  onRun: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

const iconButtonClass = 'rounded-md p-1.5 text-sidebar-foreground transition-colors hover:bg-sidebar-accent';
const actionClass = 'flex shrink-0 items-center rounded-md px-3 py-1.5 text-xs font-semibold transition-colors';

export default function AutomationProjectCard(props: AutomationProjectCardProps) {
  const { project, environments, canManage, canDelete, reloadKey, onScripts, onRun, onEdit, onDelete } = props;
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const runCount = project._count?.executions ?? 0;
  const historyId = `auto-${project.id}-history`;

  return (
    <article aria-labelledby={`auto-${project.id}-name`} className="min-w-0 rounded-xl border border-border bg-sidebar p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center space-x-3">
          <div className="rounded-lg bg-primary/10 p-2 text-primary">
            <Bot className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3 id={`auto-${project.id}-name`} className="truncate font-semibold text-foreground">{project.name}</h3>
            <span className="font-mono text-xs text-sidebar-foreground">{project.framework}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onScripts} aria-label={`Scripts for ${project.name}`} className={`${actionClass} bg-primary/10 text-primary hover:bg-primary/20`}>
            <FileCode2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> Scripts ({project._count?.scripts ?? 0})
          </button>
          {canManage && (
            <>
              <button type="button" onClick={onRun} aria-label={`Run ${project.name}`} className={`${actionClass} bg-green-500/10 text-green-500 hover:bg-green-500/20`}>
                <PlayCircle className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> Run
              </button>
              <button type="button" onClick={onEdit} aria-label={`Edit ${project.name}`} className={iconButtonClass}>
                <Pencil className="h-4 w-4" aria-hidden="true" />
              </button>
            </>
          )}
          {canDelete && (
            <button type="button" onClick={onDelete} aria-label={`Delete ${project.name}`} className={`${iconButtonClass} hover:text-red-500`}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {project.description && <p className="mt-3 text-sm text-sidebar-foreground">{project.description}</p>}

      {project.repository && (
        <div className="mt-4 truncate rounded-lg border border-border/50 bg-sidebar-accent/30 p-3 font-mono text-xs text-sidebar-foreground">
          {project.repository} {project.branch && <span className="ml-2 text-primary">@{project.branch}</span>}
        </div>
      )}

      <div className="mt-5 flex items-center justify-between border-t border-border pt-4 text-sm">
        <span className="text-sidebar-foreground">
          <History className="mb-0.5 mr-1 inline h-4 w-4" aria-hidden="true" />
          {runCount} {runCount === 1 ? 'Execution' : 'Executions'}
        </span>
        <button
          type="button"
          onClick={() => setIsHistoryOpen(!isHistoryOpen)}
          aria-expanded={isHistoryOpen}
          aria-controls={historyId}
          className="font-medium text-primary hover:underline"
        >
          {isHistoryOpen ? 'Hide History' : 'View History'}
        </button>
      </div>

      {isHistoryOpen && (
        <div id={historyId} className="mt-4">
          <ExecutionHistory
            automationProjectId={project.id}
            automationProjectName={project.name}
            environments={environments}
            canCancel={canManage}
            reloadKey={reloadKey}
          />
        </div>
      )}
    </article>
  );
}
