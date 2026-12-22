import { Link } from 'react-router';
import { Ban, CheckCircle2, CircleAlert, Clock, FolderGit2, Loader2, XCircle, type LucideIcon } from 'lucide-react';
import type { ExecutionStatus } from '@/lib/api/automation';
import type { LastRun, ProjectSummary, Ratio } from '@/lib/api/dashboard';
import { formatPercent, RUN_LABEL } from './format';
import Meter from './Meter';

const RUN_ICON: Record<ExecutionStatus, { icon: LucideIcon; color: string }> = {
  PENDING: { icon: Clock, color: 'text-sidebar-foreground' },
  RUNNING: { icon: Loader2, color: 'text-sidebar-foreground' },
  PASSED: { icon: CheckCircle2, color: 'text-green-600 dark:text-green-500' },
  FAILED: { icon: XCircle, color: 'text-destructive' },
  CANCELLED: { icon: Ban, color: 'text-sidebar-foreground' },
};

function RatioRow({ label, ratio, unit }: { label: string; ratio: Ratio; unit: string }) {
  return (
    <div>
      <dt className="text-xs text-sidebar-foreground">{label}</dt>
      <dd>
        <span className="mb-1 flex items-baseline justify-between gap-2 text-sm">
          <span className="font-semibold text-foreground">{formatPercent(ratio)}</span>
          {ratio.total > 0 && <span className="text-xs text-sidebar-foreground">{`${ratio.part}/${ratio.total} ${unit}`}</span>}
        </span>
        <Meter percent={ratio.percent} />
      </dd>
    </div>
  );
}

function LastRunValue({ run }: { run: LastRun | null }) {
  if (!run) return <>No runs yet</>;
  const { icon: Icon, color } = RUN_ICON[run.status];
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5" title={`${run.automationProject}, ${new Date(run.createdAt).toLocaleString()}`}>
      <Icon className={`h-4 w-4 ${color}`} aria-hidden="true" />
      {RUN_LABEL[run.status]} · {run.runId}
    </span>
  );
}

const factLabel = 'text-xs text-sidebar-foreground';
const factValue = 'text-sm font-medium text-foreground';

export default function ProjectCard({ project }: { project: ProjectSummary }) {
  const { openDefects } = project;
  return (
    <article className="group relative flex flex-col justify-between gap-4 rounded-xl border border-border bg-sidebar p-5 shadow-sm transition-all focus-within:border-primary hover:border-primary/50 hover:shadow-md">
      <div>
        <div className="flex items-center space-x-3">
          <div className="rounded-lg bg-primary/10 p-2 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
            <FolderGit2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <h3 className="min-w-0 truncate font-semibold text-foreground">
            {/* The link covers the whole card, but its accessible name is only the project name. */}
            <Link to={`/projects/${project.id}`} title={project.name} className="after:absolute after:inset-0 after:rounded-xl focus:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ring">
              {project.name}
            </Link>
          </h3>
        </div>
        {project.description && <p className="mt-3 line-clamp-2 text-sm text-sidebar-foreground">{project.description}</p>}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border pt-4">
        <RatioRow label="Coverage" ratio={project.coverage} unit="req." />
        <RatioRow label="Pass rate" ratio={project.passRate} unit="tests" />
        <div>
          <dt className={`${factLabel} flex items-center gap-1`}>
            Open defects
            {openDefects.critical > 0 && <CircleAlert className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />}
          </dt>
          <dd className={factValue}>
            {openDefects.critical} critical · {openDefects.high} high
          </dd>
        </div>
        <div>
          <dt className={factLabel}>Active cycles</dt>
          <dd className={factValue}>{project.activeCycles}</dd>
        </div>
        <div className="col-span-2">
          <dt className={factLabel}>Last automation run</dt>
          <dd className={factValue}>
            <LastRunValue run={project.lastRun} />
          </dd>
        </div>
      </dl>
    </article>
  );
}
