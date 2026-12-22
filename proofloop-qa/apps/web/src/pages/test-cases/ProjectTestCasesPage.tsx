import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { AlertCircle, ArrowLeft, Download, Loader2, Plus, TestTube, Upload } from 'lucide-react';
import {
  bulkChangeTestCases,
  deleteTestCase,
  duplicateTestCase,
  exportTestCases,
  getProjectHints,
  getProjectTestCaseTags,
  getProjectTestCasesPage,
  getTestCase,
  type BulkChange,
  type ProjectHints,
  type TestCase,
} from '@/lib/api/test-cases';
import { getProject } from '@/lib/api/projects';
import { getProjectRequirements, type RequirementSummary } from '@/lib/api/requirements';
import { getApiErrorMessage, getApiStatus } from '@/lib/api-error';
import { canCreateTestCase } from '@/lib/permissions';
import { useAuth } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import BulkActionBar from '@/components/test-cases/BulkActionBar';
import { ProjectDesignHints } from '@/components/test-cases/DesignHints';
import ImportTestCasesDialog from '@/components/test-cases/ImportTestCasesDialog';
import TestCaseFilters from '@/components/test-cases/TestCaseFilters';
import TestCaseModal from '@/components/test-cases/TestCaseModal';
import TestCaseTable from '@/components/test-cases/TestCaseTable';
import { downloadBlob } from '@/components/test-cases/download';
import { describeDelete, plural, sumUsage } from '@/components/test-cases/labels';
import { PAGE_SIZE, readFilter, readPage, toQuery, withParam } from '@/components/test-cases/list-params';

type OpenDialog =
  | { kind: 'create' | 'import' }
  | { kind: 'edit'; testCase: TestCase }
  | { kind: 'delete'; testCases: TestCase[] };

const EMPTY_SELECTION: ReadonlySet<string> = new Set();

/** Project name and requirements: loaded once per project. */
function useProjectContext(projectId: string) {
  const [projectName, setProjectName] = useState<string | null>(null);
  const [requirements, setRequirements] = useState<RequirementSummary[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isCurrent = true;
    Promise.all([getProject(projectId), getProjectRequirements(projectId)])
      .then(([project, reqs]) => {
        if (!isCurrent) return;
        setProjectName(project.name);
        setRequirements(reqs);
      })
      .catch((err: unknown) => {
        if (isCurrent) setError(getApiStatus(err) === 404 ? 'Project not found' : 'Failed to load Test Case Studio');
      });
    return () => {
      isCurrent = false;
    };
  }, [projectId]);

  return { projectName, requirements, error };
}

/** One page of test cases for the filters in the URL, plus the project's tags and design hints. */
function useTestCaseList(projectId: string, params: URLSearchParams) {
  const [page, setPage] = useState<{ items: TestCase[]; total: number } | null>(null);
  const [tags, setTags] = useState<{ tag: string; count: number }[]>([]);
  const [hints, setHints] = useState<ProjectHints | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const paramString = params.toString();

  useEffect(() => {
    let isCurrent = true; // a slow answer for old filters must not replace a newer one
    getProjectTestCasesPage(projectId, toQuery(new URLSearchParams(paramString)))
      .then((result) => {
        if (!isCurrent) return;
        setPage(result);
        setError(null);
      })
      .catch((err: unknown) => {
        if (isCurrent) setError(getApiErrorMessage(err, 'Failed to load test cases'));
      });
    return () => {
      isCurrent = false;
    };
  }, [projectId, paramString, version]);

  useEffect(() => {
    let isCurrent = true;
    Promise.all([getProjectTestCaseTags(projectId), getProjectHints(projectId)])
      .then(([tagList, report]) => {
        if (!isCurrent) return;
        setTags(tagList);
        setHints(report);
      })
      .catch((err: unknown) => console.error('Tags and design hints could not be loaded', err)); // optional extras
    return () => {
      isCurrent = false;
    };
  }, [projectId, version]);

  const reload = useCallback(() => setVersion((current) => current + 1), []);
  return { page, tags, hints, error, reload };
}

export default function ProjectTestCasesPage() {
  const { projectId = '' } = useParams<{ projectId: string }>();
  // The key resets selection, dialogs and messages when the project changes.
  return <Studio key={projectId} projectId={projectId} />;
}

function Studio({ projectId }: { projectId: string }) {
  const { user } = useAuth();
  const canWrite = canCreateTestCase(user?.role);
  const [params, setParams] = useSearchParams();
  const context = useProjectContext(projectId);
  const { page, tags, hints, error: listError, reload } = useTestCaseList(projectId, params);
  const [selected, setSelected] = useState(EMPTY_SELECTION);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const hintsById = useMemo(() => new Map(hints?.results.map((result) => [result.testCaseId, result.hints])), [hints]);
  const closeDialog = () => setDialog(null);

  const setParam = useCallback(
    (key: string, value: string) => {
      setSelected(EMPTY_SELECTION); // never act on rows that are no longer visible
      // The address bar, not `params`: rendering lags behind navigation, so two quick changes would
      // otherwise both start from the old filters and the second would undo the first.
      setParams(withParam(new URLSearchParams(window.location.search), key, value), { replace: key === 'q' });
    },
    [setParams],
  );

  const finish = (message: string) => {
    setSelected(EMPTY_SELECTION);
    setNotice(message);
    reload();
  };

  const attempt = async (action: () => Promise<void>, fallback: string) => {
    setActionError(null);
    try {
      await action();
    } catch (err) {
      setActionError(getApiErrorMessage(err, fallback));
    }
  };

  if (context.error) return <LoadError message={context.error} />;
  if (context.projectName === null || (!page && !listError)) {
    return (
      <div className="flex h-96 items-center justify-center" role="status" aria-label="Loading test cases">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const items = page?.items ?? [];
  const isFiltered = Object.keys(readFilter(params)).length > 0;
  const isProjectEmpty = !!page && page.total === 0 && !isFiltered;

  const goToPage = (next: number) => setParam('page', next > 1 ? String(next) : '');

  const removeTestCases = async (testCases: TestCase[]) => {
    if (testCases.length === 1) await deleteTestCase(testCases[0].id);
    else await bulkChangeTestCases(projectId, testCases.map(({ id }) => id), { action: 'delete' });
    finish(`${testCases.length === 1 ? testCases[0].tcId : plural(testCases.length, 'test case')} deleted.`);
    // The last page can disappear with its rows.
    if (testCases.length === items.length && readPage(params) > 1) goToPage(readPage(params) - 1);
  };

  const applyBulk = async (change: BulkChange) => {
    const count = await bulkChangeTestCases(projectId, [...selected], change);
    finish(`${plural(count, 'test case')} updated.`);
  };

  const actions = {
    onEdit: (testCase: TestCase) =>
      void attempt(async () => setDialog({ kind: 'edit', testCase: await getTestCase(testCase.id) }), 'Failed to load the test case'),
    onDuplicate: (testCase: TestCase) =>
      void attempt(async () => finish(`${testCase.tcId} duplicated as ${(await duplicateTestCase(testCase.id)).tcId}.`), 'Failed to duplicate the test case'),
    onDelete: (testCase: TestCase) => setDialog({ kind: 'delete', testCases: [testCase] }),
  };

  const download = () =>
    void attempt(async () => downloadBlob(await exportTestCases(projectId, readFilter(params)), 'test-cases.csv'), 'The export failed');

  return (
    <div className="space-y-6">
      <Link to={`/projects/${projectId}`} className="inline-flex items-center text-sm font-medium text-sidebar-foreground hover:text-foreground">
        <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" /> Back to {context.projectName}
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Test Case Studio</h1>
          <p className="mt-1 text-sm text-sidebar-foreground">Design, link, and manage execution scenarios.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!isProjectEmpty && (
            <Button variant="outline" onClick={download}>
              <Download aria-hidden="true" /> {isFiltered ? 'Export filtered CSV' : 'Export CSV'}
            </Button>
          )}
          {canWrite && (
            <>
              <Button variant="outline" onClick={() => setDialog({ kind: 'import' })}><Upload aria-hidden="true" /> Import CSV</Button>
              <Button onClick={() => setDialog({ kind: 'create' })}><Plus aria-hidden="true" /> New Test Case</Button>
            </>
          )}
        </div>
      </div>

      <p role="status" className={notice ? 'text-sm text-foreground' : 'sr-only'}>{notice}</p>
      {(actionError ?? listError) && <ErrorBox>{actionError ?? listError}</ErrorBox>}
      {hints && <ProjectDesignHints report={hints} />}

      {isProjectEmpty ? (
        <EmptyState title="No test cases designed">Create execution scenarios to validate your requirements.</EmptyState>
      ) : (
        <>
          <TestCaseFilters
            params={params}
            tags={tags}
            requirements={context.requirements}
            onChange={setParam}
            onClear={() => {
              setSelected(EMPTY_SELECTION);
              setParams({});
            }}
          />
          {selected.size > 0 && (
            <BulkActionBar
              count={selected.size}
              onApply={applyBulk}
              onDelete={() => setDialog({ kind: 'delete', testCases: items.filter(({ id }) => selected.has(id)) })}
              onClear={() => setSelected(EMPTY_SELECTION)}
            />
          )}
          {items.length > 0 ? (
            <TestCaseTable testCases={items} hints={hintsById} selected={selected} onSelect={setSelected} actions={canWrite ? actions : undefined} />
          ) : (
            page && <EmptyState title="No matching test cases">Change or clear the filters to see more.</EmptyState>
          )}
          {page && <Pager current={readPage(params)} total={page.total} onChange={goToPage} />}
        </>
      )}

      {dialog?.kind === 'create' && (
        <TestCaseModal
          projectId={projectId}
          requirements={context.requirements}
          onClose={closeDialog}
          onSaved={(saved) => {
            closeDialog();
            finish(`${saved.tcId} created.`);
          }}
        />
      )}
      {dialog?.kind === 'edit' && (
        <TestCaseModal
          projectId={projectId}
          testCase={dialog.testCase}
          requirements={context.requirements}
          onClose={closeDialog}
          onSaved={(saved) => {
            closeDialog();
            finish(`${saved.tcId} saved.`);
          }}
        />
      )}
      {dialog?.kind === 'import' && (
        <ImportTestCasesDialog
          projectId={projectId}
          onClose={closeDialog}
          onImported={(count) => {
            closeDialog();
            finish(`${plural(count, 'test case')} imported.`);
          }}
        />
      )}
      {dialog?.kind === 'delete' && (
        <ConfirmDialog
          open
          title={dialog.testCases.length === 1 ? `Delete ${dialog.testCases[0].tcId}?` : `Delete ${dialog.testCases.length} test cases?`}
          description={describeDelete(sumUsage(dialog.testCases.map(({ usage }) => usage)))}
          onConfirm={() => removeTestCases(dialog.testCases)}
          onClose={closeDialog}
        />
      )}
    </div>
  );
}

function ErrorBox({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center space-x-2 rounded-md border border-red-500/20 bg-red-500/10 p-4 text-red-500" role="alert">
      <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className="text-sm font-medium">{children}</span>
    </div>
  );
}

function LoadError({ message }: { message: string }) {
  return (
    <div className="space-y-4">
      <Link to="/" className="inline-flex items-center text-sm font-medium text-sidebar-foreground hover:text-foreground">
        <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" /> Back to Dashboard
      </Link>
      <ErrorBox>{message}</ErrorBox>
    </div>
  );
}

function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-sidebar/50 p-4 text-center">
      <TestTube className="mb-4 h-10 w-10 text-sidebar-foreground opacity-50" aria-hidden="true" />
      <h2 className="text-lg font-medium text-foreground">{title}</h2>
      <p className="mt-1 text-sm text-sidebar-foreground">{children}</p>
    </div>
  );
}

function Pager({ current, total, onChange }: { current: number; total: number; onChange: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return (
    <nav aria-label="Pages" className="flex items-center justify-between text-sm text-sidebar-foreground">
      <span>{plural(total, 'test case')}</span>
      {(pages > 1 || current > 1) && (
        <span className="flex items-center gap-2">
          <Button variant="outline" size="sm" disabled={current <= 1} onClick={() => onChange(Math.min(current - 1, pages))}>Previous</Button>
          Page {current} of {pages}
          <Button variant="outline" size="sm" disabled={current >= pages} onClick={() => onChange(current + 1)}>Next</Button>
        </span>
      )}
    </nav>
  );
}
