import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router';
import { ArrowLeft, Loader2, AlertCircle, Send } from 'lucide-react';
import {
  getApiCollection,
  getApiRequests,
  createApiRequest,
  updateApiRequest,
  deleteApiRequest,
  duplicateApiRequest,
  reorderApiRequests,
  type ApiCollectionDetail,
  type ApiRequest,
  type CreateApiRequestData,
} from '@/lib/api/api-intelligence';
import { getEnvironments, type Environment } from '@/lib/api/environments';
import { getApiErrorMessage, getApiStatus } from '@/lib/api-error';
import { canDeleteApiCollection, canManageApiIntelligence } from '@/lib/permissions';
import { useAuth } from '@/contexts/auth-context';
import CollectionHeader from '@/components/api-intelligence/CollectionHeader';
import ExecutionConsole from '@/components/api-intelligence/ExecutionConsole';
import { ErrorNote } from '@/components/api-intelligence/Modal';
import RequestBuilderForm from '@/components/api-intelligence/RequestBuilderForm';
import RequestDetails from '@/components/api-intelligence/RequestDetails';
import RequestHistory from '@/components/api-intelligence/RequestHistory';
import RequestList from '@/components/api-intelligence/RequestList';
import RunRequestModal from '@/components/api-intelligence/RunRequestModal';
import { useExecutionResults } from '@/components/api-intelligence/use-execution-results';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

type Mode = 'view' | 'create' | 'edit';

export default function ApiCollectionDetailPage() {
  const { collectionId } = useParams<{ collectionId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const allowEdit = canManageApiIntelligence(user?.role);

  const [collection, setCollection] = useState<ApiCollectionDetail | null>(null);
  const [requests, setRequests] = useState<ApiRequest[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('view');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [environmentsFailed, setEnvironmentsFailed] = useState(false);
  const [runTarget, setRunTarget] = useState<{ id: string; name: string; endpoint: string } | null>(null);
  const { results, show } = useExecutionResults();
  const [runsSeen, setRunsSeen] = useState(0);

  useEffect(() => {
    const fetchData = async () => {
      if (!collectionId) return;
      try {
        const [collectionData, requestData] = await Promise.all([getApiCollection(collectionId), getApiRequests(collectionId)]);
        setCollection(collectionData);
        setRequests(requestData);
        try {
          setEnvironments(await getEnvironments(collectionData.project.id));
        } catch {
          setEnvironmentsFailed(true); // page still usable; the run dialog says so
        }
      } catch (err) {
        setError(getApiStatus(err) === 404 ? 'API Collection not found' : 'Failed to load requests');
      } finally {
        setIsLoading(false);
      }
    };
    fetchData();
  }, [collectionId]);

  const selected = requests.find((r) => r.id === selectedId) ?? null;

  const open = (id: string | null, nextMode: Mode = 'view') => {
    setSelectedId(id);
    setServerError(null);
    setMode(nextMode); // RequestBuilderForm mounts fresh, so the form starts from the saved state
  };

  const handleSave = async (payload: CreateApiRequestData) => {
    if (!collectionId) return;
    try {
      setServerError(null);
      if (mode === 'edit' && selected) {
        const saved = await updateApiRequest(selected.id, payload);
        setRequests((prev) => prev.map((r) => (r.id === saved.id ? saved : r)));
        open(saved.id);
      } else {
        const created = await createApiRequest(collectionId, payload);
        setRequests((prev) => [...prev, created]); // server appends (highest sequence number)
        open(created.id);
      }
    } catch (err) {
      setServerError(getApiErrorMessage(err, 'Failed to save request'));
    }
  };

  const handleDuplicate = async (id: string) => {
    try {
      setServerError(null);
      const copy = await duplicateApiRequest(id);
      setRequests((prev) => [...prev, copy]);
      open(copy.id);
    } catch (err) {
      setServerError(getApiErrorMessage(err, 'Failed to duplicate the request'));
    }
  };

  const handleDelete = async () => {
    if (!selected) return;
    await deleteApiRequest(selected.id);
    setRequests((prev) => prev.filter((r) => r.id !== selected.id));
    open(null);
  };

  const handleReorder = async (requestIds: string[]) => {
    if (!collectionId) return;
    await reorderApiRequests(collectionId, requestIds);
    setRequests(await getApiRequests(collectionId));
  };

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center" role="status" aria-label="Loading API requests">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !collection) {
    return (
      <div className="space-y-4">
        <Link to="/api-collections" className="inline-flex items-center text-sm font-medium text-sidebar-foreground hover:text-foreground">
          <ArrowLeft className="mr-2 h-4 w-4" /> Back to API Intelligence
        </Link>
        <div className="flex items-center space-x-2 rounded-md border border-red-500/20 bg-red-500/10 p-4 text-red-500" role="alert">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <span className="text-sm font-medium">{error ?? 'Failed to load requests'}</span>
        </div>
      </div>
    );
  }

  const collectionsPath = `/projects/${collection.project.id}/api-collections`;
  const result = selected ? results[selected.id] : undefined;

  return (
    <div className="space-y-4">
      <Link to={collectionsPath} className="inline-flex items-center text-sm font-medium text-sidebar-foreground hover:text-foreground">
        <ArrowLeft className="mr-2 h-4 w-4" /> Back to {collection.project.name} collections
      </Link>
      <CollectionHeader
        collection={collection}
        requestCount={requests.length}
        environments={environments}
        canEdit={allowEdit}
        canDelete={canDeleteApiCollection(user?.role)}
        onEnvironmentsChange={(update) => setEnvironments((prev) => update(prev).sort((a, b) => a.name.localeCompare(b.name)))}
        onSaved={(saved) => setCollection((prev) => prev && { ...prev, name: saved.name, description: saved.description })}
        onDeleted={() => navigate(collectionsPath)}
        onRunsClosed={() => setRunsSeen((n) => n + 1)}
      />

      {/* Master-detail: stacked on small screens, side by side from md. */}
      <div className="flex min-h-[600px] flex-col overflow-hidden rounded-xl border border-border md:h-[calc(100vh-14rem)] md:flex-row">
        <RequestList
          requests={requests}
          selectedId={selectedId}
          isCreating={mode === 'create'}
          canEdit={allowEdit}
          onSelect={open}
          onCreate={() => open(null, 'create')}
          onReorder={handleReorder}
        />

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-background">
          {mode === 'create' || (mode === 'edit' && selected) ? (
            <RequestBuilderForm
              key={selected?.id ?? 'new'}
              initial={selected ?? undefined}
              onSubmit={handleSave}
              onCancel={() => open(selectedId)}
              serverError={serverError}
            />
          ) : selected ? (
            <div className="flex-1 overflow-y-auto">
              {serverError && <div className="p-4"><ErrorNote message={serverError} /></div>}
              <RequestDetails
                request={selected}
                onRun={allowEdit ? () => setRunTarget({ id: selected.id, name: selected.name, endpoint: selected.endpoint }) : undefined}
                isRunning={result?.status === 'PENDING'}
                onEdit={allowEdit ? () => open(selected.id, 'edit') : undefined}
                onDuplicate={allowEdit ? () => void handleDuplicate(selected.id) : undefined}
                onDelete={allowEdit ? () => setIsDeleting(true) : undefined}
              />
              {result && <ExecutionConsole execution={result} />}
              <RequestHistory key={selected.id} requestId={selected.id} refreshKey={`${result?.id}:${result?.status}:${runsSeen}`} onOpen={show} />
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-sidebar-foreground">
              <Send className="mb-4 h-12 w-12 opacity-20" aria-hidden="true" />
              <h2 className="text-xl font-medium text-foreground">API Workspace</h2>
              <p className="mt-1 text-sm">
                {allowEdit ? 'Select a request from the list or create a new one.' : 'Select a request from the list.'}
              </p>
            </div>
          )}
        </div>
      </div>

      {allowEdit && (
        <RunRequestModal
          target={runTarget}
          environments={environments}
          environmentsFailed={environmentsFailed}
          onClose={() => setRunTarget(null)}
          onExecuted={show}
        />
      )}
      <ConfirmDialog
        open={isDeleting && selected !== null}
        title={`Delete request ${selected?.name ?? ''}?`}
        description="This also deletes its execution history, including its results in past collection runs."
        onConfirm={handleDelete}
        onClose={() => setIsDeleting(false)}
      />
    </div>
  );
}
