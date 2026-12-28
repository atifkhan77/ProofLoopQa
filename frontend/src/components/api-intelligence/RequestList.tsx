import { useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Loader2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ApiRequest } from '@/lib/api/api-intelligence';
import { getApiErrorMessage } from '@/lib/api-error';
import { METHOD_COLORS } from './method-colors';

interface RequestListProps {
  requests: ApiRequest[];
  selectedId: string | null;
  isCreating: boolean;
  canEdit: boolean;
  onSelect: (id: string) => void;
  onCreate: () => void;
  /** Saves the complete new order; rejects when the API refuses it. */
  onReorder: (requestIds: string[]) => Promise<void>;
}

const iconButton = 'rounded-md p-1 text-sidebar-foreground transition-colors hover:bg-primary/10 hover:text-primary disabled:opacity-30';

export default function RequestList({ requests, selectedId, isCreating, canEdit, onSelect, onCreate, onReorder }: RequestListProps) {
  const [isReordering, setIsReordering] = useState(false);

  return (
    <nav aria-label="API requests" className="flex max-h-72 shrink-0 flex-col border-b border-border bg-sidebar/30 md:max-h-none md:w-72 md:border-r md:border-b-0">
      <div className="flex items-center justify-between border-b border-border bg-sidebar p-4">
        <span className="font-bold text-foreground">API Requests</span>
        {canEdit && !isReordering && (
          <div className="flex gap-1">
            {requests.length > 1 && (
              <button type="button" onClick={() => setIsReordering(true)} aria-label="Change order" className={iconButton}>
                <ArrowUpDown className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
            <button type="button" onClick={onCreate} aria-label="New request" className={iconButton}>
              <Plus className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      {isReordering ? (
        <OrderEditor requests={requests} onSave={onReorder} onClose={() => setIsReordering(false)} />
      ) : (
        <ul className="flex-1 space-y-1 overflow-y-auto p-2">
          {requests.length === 0 && !isCreating && (
            <li className="p-4 text-center text-xs text-sidebar-foreground">
              {canEdit ? 'No requests. Click + to build one.' : 'No requests yet.'}
            </li>
          )}
          {requests.map((req) => {
            const active = selectedId === req.id && !isCreating;
            return (
              <li key={req.id}>
                <button
                  type="button"
                  onClick={() => onSelect(req.id)}
                  aria-current={active ? 'true' : undefined}
                  className={`flex w-full items-center space-x-3 rounded-md px-3 py-2 text-left text-sm transition-colors ${
                    active ? 'bg-primary/10 text-foreground' : 'text-sidebar-foreground hover:bg-sidebar-accent'
                  }`}
                >
                  <span className={`w-12 shrink-0 text-[10px] font-bold ${METHOD_COLORS[req.method]}`}>{req.method}</span>
                  <span className="truncate font-medium">{req.name}</span>
                </button>
              </li>
            );
          })}
          {isCreating && (
            <li className="flex w-full items-center space-x-3 rounded-md bg-primary/10 px-3 py-2 text-left text-sm text-foreground">
              <span className="w-12 text-[10px] font-bold text-sidebar-foreground">NEW</span>
              <span className="truncate font-medium italic">Unsaved Request...</span>
            </li>
          )}
        </ul>
      )}
    </nav>
  );
}

interface OrderEditorProps {
  requests: ApiRequest[];
  onSave: (requestIds: string[]) => Promise<void>;
  onClose: () => void;
}

/** Up/down buttons instead of drag and drop: works with keyboard and touch. */
function OrderEditor({ requests, onSave, onClose }: OrderEditorProps) {
  const [order, setOrder] = useState(requests);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const move = (index: number, by: -1 | 1) =>
    setOrder((prev) => {
      const next = [...prev];
      [next[index], next[index + by]] = [next[index + by], next[index]];
      return next;
    });

  const save = async () => {
    setIsSaving(true);
    setError(null);
    try {
      await onSave(order.map((r) => r.id));
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to save the order'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <ol aria-label="Request order" className="flex-1 space-y-1 overflow-y-auto p-2">
        {order.map((req, index) => (
          <li key={req.id} className="flex items-center gap-1 rounded-md px-3 py-1.5 text-sm text-foreground">
            <span className="min-w-0 flex-1 truncate font-medium">{req.name}</span>
            <button type="button" aria-label={`Move ${req.name} up`} disabled={index === 0} onClick={() => move(index, -1)} className={iconButton}>
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            </button>
            <button type="button" aria-label={`Move ${req.name} down`} disabled={index === order.length - 1} onClick={() => move(index, 1)} className={iconButton}>
              <ArrowDown className="h-4 w-4" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ol>
      <div className="space-y-2 border-t border-border p-3">
        {error && <p role="alert" className="text-xs text-red-500">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={onClose} disabled={isSaving}>Cancel</Button>
          <Button type="button" size="sm" onClick={() => void save()} disabled={isSaving}>
            {isSaving && <Loader2 className="animate-spin" aria-hidden="true" />} Save order
          </Button>
        </div>
      </div>
    </>
  );
}
