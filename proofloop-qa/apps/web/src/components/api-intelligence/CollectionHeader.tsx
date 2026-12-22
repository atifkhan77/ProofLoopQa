import { useState } from 'react';
import { Globe, History, Pencil, PlayCircle, Trash2 } from 'lucide-react';
import ManageEnvironmentsModal from '@/components/automation/ManageEnvironmentsModal';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { deleteApiCollection, type ApiCollection, type ApiCollectionDetail } from '@/lib/api/api-intelligence';
import type { Environment } from '@/lib/api/environments';
import CollectionFormModal from './CollectionFormModal';
import CollectionRunsModal from './CollectionRunsModal';
import RunCollectionModal from './RunCollectionModal';

interface CollectionHeaderProps {
  collection: ApiCollectionDetail;
  requestCount: number;
  environments: Environment[];
  canEdit: boolean;
  canDelete: boolean;
  onEnvironmentsChange: (update: (previous: Environment[]) => Environment[]) => void;
  onSaved: (collection: ApiCollection) => void;
  onDeleted: () => void;
  /** Requests were executed outside the request view: its history is out of date. */
  onRunsClosed: () => void;
}

type OpenDialog = { kind: 'edit' | 'delete' | 'run' | 'environments' } | { kind: 'runs'; runId: string | null } | null;

export default function CollectionHeader(props: CollectionHeaderProps) {
  const { collection, requestCount, environments, canEdit, canDelete, onEnvironmentsChange } = props;
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const close = () => setDialog(null);

  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="break-words text-2xl font-bold tracking-tight text-foreground">{collection.name}</h1>
        {collection.description && <p className="mt-1 text-sm text-sidebar-foreground">{collection.description}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {canEdit && (
          <Button type="button" size="sm" disabled={requestCount === 0} onClick={() => setDialog({ kind: 'run' })}>
            <PlayCircle aria-hidden="true" /> Run collection
          </Button>
        )}
        <Button type="button" size="sm" variant="outline" onClick={() => setDialog({ kind: 'runs', runId: null })}>
          <History aria-hidden="true" /> Run history
        </Button>
        {canEdit && (
          <>
            <Button type="button" size="sm" variant="outline" onClick={() => setDialog({ kind: 'environments' })}>
              <Globe aria-hidden="true" /> Environments
            </Button>
            <Button type="button" size="icon-sm" variant="outline" aria-label="Edit collection" onClick={() => setDialog({ kind: 'edit' })}>
              <Pencil aria-hidden="true" />
            </Button>
          </>
        )}
        {canDelete && (
          <Button type="button" size="icon-sm" variant="outline" aria-label="Delete collection" onClick={() => setDialog({ kind: 'delete' })}>
            <Trash2 aria-hidden="true" />
          </Button>
        )}
      </div>

      {dialog?.kind === 'edit' && <CollectionFormModal collection={collection} onClose={close} onSaved={props.onSaved} />}
      {dialog?.kind === 'run' && (
        <RunCollectionModal
          collectionId={collection.id}
          requestCount={requestCount}
          environments={environments}
          onClose={close}
          onStarted={(runId) => setDialog({ kind: 'runs', runId })}
        />
      )}
      {dialog?.kind === 'runs' && (
        <CollectionRunsModal
          collectionId={collection.id}
          initialRunId={dialog.runId}
          onClose={() => {
            close();
            props.onRunsClosed();
          }}
        />
      )}
      <ManageEnvironmentsModal
        projectId={collection.project.id}
        isOpen={dialog?.kind === 'environments'}
        onClose={close}
        environments={environments}
        onEnvironmentCreated={(env) => onEnvironmentsChange((prev) => [...prev, env])}
        onEnvironmentUpdated={(env) => onEnvironmentsChange((prev) => prev.map((e) => (e.id === env.id ? env : e)))}
        onEnvironmentDeleted={(id) => onEnvironmentsChange((prev) => prev.filter((e) => e.id !== id))}
      />
      <ConfirmDialog
        open={dialog?.kind === 'delete'}
        title={`Delete collection ${collection.name}?`}
        description={`This also deletes its ${requestCount} ${requestCount === 1 ? 'request' : 'requests'}, their execution history and all collection runs.`}
        onConfirm={async () => {
          await deleteApiCollection(collection.id);
          props.onDeleted();
        }}
        onClose={close}
      />
    </div>
  );
}
