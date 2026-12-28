import { useState } from 'react';
import { FolderGit2, Loader2, Plus } from 'lucide-react';
import DashboardTotals from '@/components/dashboard/DashboardTotals';
import ProjectCard from '@/components/dashboard/ProjectCard';
import RecentActivity from '@/components/dashboard/RecentActivity';
import CreateProjectModal from '@/components/projects/CreateProjectModal';
import { ErrorAlert } from '@/components/settings/SettingsParts';
import { useResource } from '@/components/settings/use-resource';
import { useAuth } from '@/contexts/auth-context';
import { getDashboardSummary, type DashboardSummary } from '@/lib/api/dashboard';
import { canCreateProject } from '@/lib/permissions';

function NoProjects({ onCreate }: { onCreate?: () => void }) {
  return (
    <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-sidebar/50 p-4 text-center">
      <FolderGit2 className="mb-4 h-10 w-10 text-sidebar-foreground opacity-50" aria-hidden="true" />
      <h2 className="text-lg font-medium text-foreground">No projects yet</h2>
      <p className="mt-1 text-sm text-sidebar-foreground">
        {onCreate ? 'Get started by creating your first project.' : 'Ask a QA Lead or Admin to create a project.'}
      </p>
      {onCreate && (
        <button
          type="button"
          onClick={onCreate}
          className="mt-4 flex items-center rounded-md bg-primary/10 px-4 py-2 text-sm font-medium text-primary transition-colors hover:bg-primary/20"
        >
          <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
          Create Project
        </button>
      )}
    </div>
  );
}

function DashboardContent({ summary, onCreate }: { summary: DashboardSummary; onCreate?: () => void }) {
  const { totals, projects, recentActivity } = summary;
  return (
    <>
      {projects.length === 0 ? (
        <NoProjects onCreate={onCreate} />
      ) : (
        <>
          <DashboardTotals totals={totals} />
          <section aria-labelledby="projects-heading" className="space-y-3">
            <h2 id="projects-heading" className="font-semibold text-foreground">Projects</h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {projects.map((project) => (
                <ProjectCard key={project.id} project={project} />
              ))}
            </div>
          </section>
        </>
      )}
      {recentActivity && <RecentActivity entries={recentActivity} projects={projects} />}
    </>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const { data, error, isLoading, reload } = useResource(getDashboardSummary, 'Failed to load projects. Please try again later.');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const openModal = canCreateProject(user?.role) ? () => setIsModalOpen(true) : undefined;

  if (isLoading && !data) {
    return (
      <div className="flex h-96 items-center justify-center" role="status" aria-label="Loading projects">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Dashboard</h1>
          <p className="mt-1 text-sm text-sidebar-foreground">Quality across your projects, from recorded results.</p>
        </div>
        {openModal && (
          <button
            type="button"
            onClick={openModal}
            className="flex items-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            New Project
          </button>
        )}
      </div>

      <ErrorAlert message={error} onRetry={reload} />
      {data && <DashboardContent summary={data} onCreate={openModal} />}
      {openModal && <CreateProjectModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} onSuccess={reload} />}
    </div>
  );
}
