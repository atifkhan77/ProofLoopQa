import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, Link } from 'react-router';
import { ArrowLeft, Loader2, AlertCircle, Plus, Bug, Download } from 'lucide-react';
import { exportDefects, type Defect } from '@/lib/api/defects';
import { getProject } from '@/lib/api/projects';
import { getApiErrorMessage } from '@/lib/api-error';
import { useAuth } from '@/contexts/auth-context';
import { canManageDefects } from '@/lib/permissions';
import { Button } from '@/components/ui/button';
import DefectDetailPanel from '@/components/defects/DefectDetailPanel';
import DefectFiltersBar from '@/components/defects/DefectFiltersBar';
import DefectTable from '@/components/defects/DefectTable';
import ManageDefectModal from '@/components/defects/ManageDefectModal';
import { useDefectList } from '@/components/defects/use-defect-list';
import { useDefectParams } from '@/components/defects/use-defect-params';

// Separate chunk: the chart library is only needed on this tab.
const DefectTrendsView = lazy(() => import('@/components/defects/DefectTrendsView'));

/** Server-side paging (PERF-03): large projects no longer download every defect. */
const PAGE_SIZE = 50;

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

function Spinner({ label }: { label: string }) {
  return (
    <div className="flex h-96 items-center justify-center" role="status" aria-label={label}>
      <Loader2 className="h-8 w-8 animate-spin text-primary" />
    </div>
  );
}

function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="flex items-center space-x-2 rounded-md border border-red-500/20 bg-red-500/10 p-4 text-red-500" role="alert">
      <AlertCircle className="h-5 w-5 shrink-0" />
      <span className="text-sm font-medium">{message}</span>
    </div>
  );
}

function EmptyState({ hasFilters }: { hasFilters: boolean }) {
  return (
    <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-sidebar/50">
      <Bug className="mb-4 h-10 w-10 text-sidebar-foreground opacity-50" aria-hidden="true" />
      <h3 className="text-lg font-medium text-foreground">No defects found</h3>
      <p className="mt-1 text-sm text-sidebar-foreground">
        {hasFilters ? 'Try adjusting your search.' : 'No defects have been reported for this project.'}
      </p>
    </div>
  );
}

function Pager({ page, total, shown, isLoading, onPage }: { page: number; total: number; shown: number; isLoading: boolean; onPage: (page: number) => void }) {
  const offset = (page - 1) * PAGE_SIZE;
  return (
    <nav className="flex items-center justify-between text-sm text-sidebar-foreground" aria-label="Defect pages">
      <span aria-live="polite">{isLoading ? 'Loading…' : `Showing ${offset + 1}–${offset + shown} of ${total}`}</span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" onClick={() => onPage(page - 1)} disabled={page === 1 || isLoading}>Previous</Button>
        <Button variant="outline" size="sm" onClick={() => onPage(page + 1)} disabled={offset + PAGE_SIZE >= total || isLoading}>Next</Button>
      </div>
    </nav>
  );
}

function ProjectDefects({ projectId }: { projectId: string }) {
  const { user } = useAuth();
  const { filters, hasFilters, sort, order, page, view, weeks, defectId, update } = useDefectParams();
  const listParams = useMemo(
    () => (view === 'list' ? { ...filters, sort, order, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE } : null),
    [view, filters, sort, order, page],
  );
  const { page: result, error, isLoading, reload } = useDefectList(projectId, listParams);
  const [projectName, setProjectName] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingDefect, setEditingDefect] = useState<Defect | null>(null);
  const [savedRevision, setSavedRevision] = useState(0);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const allowManage = canManageDefects(user?.role);
  const defects = result?.items ?? [];
  const total = result?.total ?? 0;

  useEffect(() => {
    getProject(projectId)
      .then((p) => setProjectName(p.name))
      .catch(() => setProjectName('project')); // the defects request reports 404 / failures
  }, [projectId]);

  // The last defect of the last page was deleted, or the link is outdated: go to the last page.
  useEffect(() => {
    if (!isLoading && total > 0 && defects.length === 0) update({ page: String(Math.ceil(total / PAGE_SIZE)) }, { replace: true });
  }, [isLoading, total, defects.length, update]);

  const closeModal = useCallback(() => setIsModalOpen(false), []);
  const openModal = (defect: Defect | null) => {
    setEditingDefect(defect);
    setIsModalOpen(true);
  };
  const handleSaved = () => {
    reload();
    setSavedRevision((r) => r + 1);
  };

  const handleExport = async () => {
    setIsExporting(true);
    setExportError(null);
    try {
      downloadBlob(await exportDefects(projectId, filters), 'defects.csv');
    } catch (err) {
      setExportError(getApiErrorMessage(err, 'The export failed. Please try again.'));
    } finally {
      setIsExporting(false);
    }
  };

  if (view === 'list' && isLoading && !result && !error) return <Spinner label="Loading defects" />;

  if (view === 'list' && error === 'Project not found') {
    return (
      <div className="space-y-4">
        <Link to="/" className="inline-flex items-center text-sm font-medium text-sidebar-foreground hover:text-foreground">
          <ArrowLeft className="mr-2 h-4 w-4" /> Back to Dashboard
        </Link>
        <ErrorBanner message={error} />
      </div>
    );
  }

  const tabClass = (tab: typeof view) =>
    `border-b-2 px-1 pb-2 text-sm font-medium ${view === tab ? 'border-primary text-foreground' : 'border-transparent text-sidebar-foreground hover:text-foreground'}`;

  return (
    <div className="space-y-6">
      <Link to={`/projects/${projectId}`} className="inline-flex items-center text-sm font-medium text-sidebar-foreground hover:text-foreground">
        <ArrowLeft className="mr-2 h-4 w-4" /> Back to {projectName}
      </Link>

      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Defect Intelligence</h1>
          <p className="mt-1 text-sm text-sidebar-foreground">Track and resolve active bugs across the project.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {view === 'list' && (
            <Button variant="outline" onClick={() => void handleExport()} disabled={isExporting}>
              {isExporting ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />} Export CSV
            </Button>
          )}
          {allowManage && (
            <Button onClick={() => openModal(null)}>
              <Plus aria-hidden="true" /> Report Bug
            </Button>
          )}
        </div>
      </div>

      <nav aria-label="Defect views" className="flex gap-6 border-b border-border">
        <Link to={`/projects/${projectId}/defects`} aria-current={view === 'list' ? 'page' : undefined} className={tabClass('list')}>List</Link>
        <Link to={`/projects/${projectId}/defects?view=trends`} aria-current={view === 'trends' ? 'page' : undefined} className={tabClass('trends')}>Trends</Link>
      </nav>

      {view === 'trends' ? (
        <Suspense fallback={<Spinner label="Loading trends" />}>
          {/* savedRevision: a defect reported or edited on this tab changes the figures. */}
          <DefectTrendsView key={savedRevision} projectId={projectId} weeks={weeks} onWeeksChange={(value) => update({ weeks: String(value) })} />
        </Suspense>
      ) : (
        <>
          <DefectFiltersBar projectId={projectId} filters={filters} onChange={update} />
          {exportError && <ErrorBanner message={exportError} />}
          {error && <ErrorBanner message={error} />}
          {!error && defects.length === 0 && !isLoading && <EmptyState hasFilters={hasFilters} />}
          {!error && defects.length > 0 && (
            <DefectTable
              defects={defects}
              sort={sort}
              order={order}
              canEdit={allowManage}
              onSort={(nextSort, nextOrder) => update({ sort: nextSort, order: nextOrder, page: undefined })}
              onOpen={(defect) => update({ defect: defect.id })}
              onEdit={openModal}
            />
          )}
          {!error && total > PAGE_SIZE && (
            <Pager page={page} total={total} shown={defects.length} isLoading={isLoading} onPage={(next) => update({ page: String(next) })} />
          )}
        </>
      )}

      {defectId && (
        <DefectDetailPanel
          key={defectId}
          projectId={projectId}
          defectId={defectId}
          savedRevision={savedRevision}
          onClose={() => update({ defect: undefined })}
          onEdit={openModal}
          onChanged={reload}
        />
      )}

      {allowManage && (
        <ManageDefectModal projectId={projectId} isOpen={isModalOpen} onClose={closeModal} onSuccess={handleSaved} existingDefect={editingDefect} />
      )}
    </div>
  );
}

export default function ProjectDefectsPage() {
  const { projectId } = useParams<{ projectId: string }>();
  // Keyed: switching projects starts with a clean list instead of the previous project's rows.
  return projectId ? <ProjectDefects key={projectId} projectId={projectId} /> : null;
}
