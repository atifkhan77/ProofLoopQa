import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowRight, CheckCircle2, ExternalLink, FileText, FolderGit2, Loader2, Network } from 'lucide-react';
import { ErrorAlert } from '@/components/requirements/ModalShell';
import { Pill } from '@/components/requirements/Pill';
import QualityOverview from '@/components/requirements/QualityOverview';
import RequirementDetailDialog from '@/components/requirements/RequirementDetailDialog';
import { Pager, RequirementFilterBar } from '@/components/requirements/RequirementListControls';
import { PRIORITY_BADGE, STATUS_BADGE, STATUS_LABEL, scoreColor } from '@/components/requirements/styles';
import { useRequirementList } from '@/components/requirements/use-requirement-list';
import { getModules, getProjects, type Module, type Project } from '@/lib/api/projects';
import { getProjectQuality, getProjectRequirementPage, type ProjectQuality, type Requirement, type RequirementFilters } from '@/lib/api/requirements';
import { getApiErrorMessage } from '@/lib/api-error';

export default function RequirementIntelligencePage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getProjects()
      .then((data) => {
        setProjects(data);
        setSelectedProjectId(data[0]?.id ?? '');
      })
      .catch((err: unknown) => setError(getApiErrorMessage(err, 'Failed to load projects')))
      .finally(() => setIsLoading(false));
  }, []);

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center" role="status" aria-label="Loading requirements">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const selectedProject = projects.find((p) => p.id === selectedProjectId);

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-border pb-5 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Requirement Intelligence</h1>
          <p className="mt-1 text-sm text-sidebar-foreground">
            Central hub for requirements, business criticality mapping, and end-to-end quality traceability.
          </p>
        </div>
        {projects.length > 0 && (
          <label className="flex items-center gap-3 text-xs font-medium text-sidebar-foreground">
            <span className="whitespace-nowrap">Active Project:</span>
            <select
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              aria-label="Select Project"
              className="min-w-0 rounded-md border border-border bg-background px-3 py-1.5 text-sm text-foreground focus:border-primary focus:outline-none"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {error && <ErrorAlert message={error} />}
      {!error && !selectedProject && <NoProjects />}
      {/* The key drops filters, page and open dialog of the previous project. */}
      {selectedProject && <ProjectRequirements key={selectedProject.id} project={selectedProject} />}
    </div>
  );
}

function NoProjects() {
  return (
    <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-sidebar/50 p-6 text-center">
      <FileText className="mb-3 h-10 w-10 text-sidebar-foreground opacity-50" />
      <h3 className="text-base font-semibold text-foreground">No Projects Found</h3>
      <p className="mt-1 max-w-sm text-xs text-sidebar-foreground">
        Create your first project to start documenting requirements and generating traceability matrices.
      </p>
      <Link to="/" className="mt-4 inline-flex items-center rounded-md bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90">
        Go to Projects
      </Link>
    </div>
  );
}

function ProjectRequirements({ project }: { project: Project }) {
  const [quality, setQuality] = useState<ProjectQuality | null>(null);
  const [modules, setModules] = useState<Module[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [openRequirementId, setOpenRequirementId] = useState<string | null>(null);

  const fetchPage = useCallback(
    (filters: RequirementFilters, limit: number, offset: number) => getProjectRequirementPage(project.id, filters, limit, offset),
    [project.id],
  );
  const list = useRequirementList(fetchPage);

  const loadQuality = useCallback(async () => {
    try {
      const [report, moduleList] = await Promise.all([getProjectQuality(project.id), getModules(project.id)]);
      setQuality(report);
      setModules(moduleList);
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to analyse the requirements'));
    }
  }, [project.id]);

  useEffect(() => {
    void loadQuality();
  }, [loadQuality]);

  const scores = useMemo(() => new Map(quality?.requirements.map((item) => [item.id, item.score])), [quality]);
  const listError = list.error ? getApiErrorMessage(list.error, 'Failed to load project requirements') : null;

  return (
    <>
      {error && <ErrorAlert message={error} />}
      {quality && <QualityOverview quality={quality} />}

      <section aria-labelledby="directory-heading" className="rounded-xl border border-border bg-sidebar shadow-sm">
        <div className="space-y-3 border-b border-border p-5">
          <div>
            <h2 id="directory-heading" className="text-base font-bold text-foreground">Requirements Directory for {project.name}</h2>
            <p className="text-xs text-sidebar-foreground">
              {list.total} requirement(s) {list.hasFilters ? 'match the filters' : 'tracked in this project'}
            </p>
          </div>
          <RequirementFilterBar filters={list.filters} onChange={list.setFilters} modules={modules} />
        </div>
        {listError && <div className="p-5"><ErrorAlert message={listError} /></div>}
        {!listError && list.isLoading && list.rows.length === 0 && (
          <div className="flex h-40 items-center justify-center" role="status" aria-label="Loading requirements">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        )}
        {!listError && !list.isLoading && list.rows.length === 0 && (
          <p className="p-8 text-center text-sm text-sidebar-foreground">
            {list.hasFilters ? 'No requirements match your filter.' : 'No requirements found for this project.'}
          </p>
        )}
        {!listError && list.rows.length > 0 && <DirectoryTable projectId={project.id} rows={list.rows} scores={scores} isBusy={list.isLoading} onOpen={setOpenRequirementId} />}
        <div className="px-5 pb-4 pt-3 empty:hidden">
          <Pager page={list.page} total={list.total} onChange={list.setPage} />
        </div>
      </section>

      <HubLinks projectId={project.id} />
      <RequirementDetailDialog
        requirementId={openRequirementId}
        onClose={() => setOpenRequirementId(null)}
        onChanged={() => {
          list.reload();
          void loadQuality();
        }}
      />
    </>
  );
}

interface DirectoryTableProps {
  projectId: string;
  rows: Requirement[];
  scores: Map<string, number>;
  isBusy: boolean;
  onOpen: (id: string) => void;
}

function DirectoryTable({ projectId, rows, scores, isBusy, onOpen }: DirectoryTableProps) {
  return (
    <div className="overflow-x-auto" aria-busy={isBusy}>
      <table className="w-full text-left text-sm">
        <thead className="border-b border-border bg-sidebar-accent/50 text-xs font-semibold uppercase tracking-wider text-sidebar-foreground">
          <tr>
            {['Requirement ID', 'Title', 'Module', 'Priority', 'Status', 'Quality'].map((label) => (
              <th key={label} scope="col" className="px-5 py-3">{label}</th>
            ))}
            <th scope="col" className="px-5 py-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((req) => {
            const score = scores.get(req.id);
            return (
              <tr key={req.id} className="transition-colors hover:bg-sidebar-accent/30">
                <td className="whitespace-nowrap px-5 py-3 font-mono font-bold text-foreground">{req.reqId}</td>
                <td className="max-w-xs truncate px-5 py-3" title={req.title}>
                  <button type="button" onClick={() => onOpen(req.id)} className="text-left font-medium text-primary hover:underline">{req.title}</button>
                </td>
                <td className="px-5 py-3 text-sidebar-foreground">{req.module?.name}</td>
                <td className="px-5 py-3"><Pill tone={PRIORITY_BADGE[req.priority]}>{req.priority}</Pill></td>
                <td className="px-5 py-3"><Pill tone={STATUS_BADGE[req.status]}>{STATUS_LABEL[req.status]}</Pill></td>
                <td className={`px-5 py-3 font-semibold ${score === undefined ? 'text-sidebar-foreground' : scoreColor(score)}`}>{score ?? '-'}</td>
                <td className="px-5 py-3 text-right">
                  <Link to={`/projects/${projectId}/traceability`} className="inline-flex items-center text-xs font-semibold text-primary hover:text-primary/80">
                    Trace <ExternalLink className="ml-1 h-3 w-3" />
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function HubLinks({ projectId }: { projectId: string }) {
  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
      <HubCard
        icon={<Network className="h-5 w-5" />}
        title="Traceability Matrix"
        text="Requirements with their risks, test cases, latest results and active defects, plus coverage gaps."
        to={`/projects/${projectId}/traceability`}
        linkLabel="Open Traceability Matrix"
      />
      <HubCard
        icon={<CheckCircle2 className="h-5 w-5" />}
        title="Release Quality Gate"
        text="Evaluate the release criteria configured for this project."
        to={`/projects/${projectId}/releases`}
        linkLabel="Evaluate Quality Gate"
      />
      <HubCard
        icon={<FolderGit2 className="h-5 w-5" />}
        title="Project Workspace"
        text="Manage modules and add requirements to them."
        to={`/projects/${projectId}`}
        linkLabel="Go to Project Modules"
      />
    </div>
  );
}

function HubCard({ icon, title, text, to, linkLabel }: { icon: ReactNode; title: string; text: string; to: string; linkLabel: string }) {
  return (
    <div className="flex flex-col justify-between rounded-xl border border-border bg-sidebar p-5 shadow-sm transition-all hover:border-primary/50">
      <div>
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">{icon}</div>
        <h3 className="text-base font-bold text-foreground">{title}</h3>
        <p className="mt-1 text-xs text-sidebar-foreground">{text}</p>
      </div>
      <Link to={to} className="mt-4 inline-flex items-center text-xs font-semibold text-primary hover:text-primary/80">
        {linkLabel} <ArrowRight className="ml-1 h-3.5 w-3.5" />
      </Link>
    </div>
  );
}
