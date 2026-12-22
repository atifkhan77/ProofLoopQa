import type { ActivityEntry, ProjectSummary } from '@/lib/api/dashboard';
import { describeAction } from './format';

interface RecentActivityProps {
  entries: ActivityEntry[];
  projects: ProjectSummary[];
}

export default function RecentActivity({ entries, projects }: RecentActivityProps) {
  const projectNames = new Map(projects.map((project) => [project.id, project.name]));
  return (
    <section aria-labelledby="recent-activity" className="rounded-xl border border-border bg-sidebar p-5">
      <h2 id="recent-activity" className="font-semibold text-foreground">Recent activity</h2>
      {entries.length === 0 ? (
        <p className="mt-3 text-sm text-sidebar-foreground">No activity recorded yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {entries.map((entry) => {
            const projectName = entry.projectId && projectNames.get(entry.projectId);
            return (
              <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2 text-sm">
                <span className="min-w-0 text-foreground [overflow-wrap:anywhere]">
                  <span className="font-medium">{describeAction(entry.action)}</span>
                  <span className="text-sidebar-foreground">
                    {projectName && ` in ${projectName}`} by {entry.user.firstName} {entry.user.lastName}
                  </span>
                </span>
                <time dateTime={entry.createdAt} className="text-xs text-sidebar-foreground">
                  {new Date(entry.createdAt).toLocaleString()}
                </time>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
