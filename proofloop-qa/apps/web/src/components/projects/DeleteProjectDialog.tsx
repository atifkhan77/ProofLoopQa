import { useState, type FormEvent } from 'react';
import { AlertDialog } from 'radix-ui';
import { Loader2 } from 'lucide-react';
import { inputClass } from '@/components/requirements/styles';
import { Button } from '@/components/ui/button';
import { getApiErrorMessage } from '@/lib/api-error';
import { deleteProject, type ProjectContent } from '@/lib/api/projects';
import { listDeletedContent } from './deletion-summary';

export interface DeletionTarget {
  id: string;
  name: string;
  counts: ProjectContent;
}

interface DeleteProjectDialogProps {
  /** Null keeps the dialog closed. */
  target: DeletionTarget | null;
  onDeleted: () => void;
  onClose: () => void;
}

/** Deletion cannot be undone, so the project name has to be typed. */
export default function DeleteProjectDialog({ target, onDeleted, onClose }: DeleteProjectDialogProps) {
  const [isBusy, setIsBusy] = useState(false);
  return (
    <AlertDialog.Root open={target !== null} onOpenChange={(open) => !open && !isBusy && onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 space-y-4 overflow-y-auto rounded-lg border border-border bg-card p-6 text-card-foreground shadow-lg">
          <AlertDialog.Title className="text-lg font-semibold">Delete project</AlertDialog.Title>
          {target && <ConfirmationForm target={target} isBusy={isBusy} setIsBusy={setIsBusy} onDeleted={onDeleted} />}
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

interface ConfirmationFormProps {
  target: DeletionTarget;
  isBusy: boolean;
  setIsBusy: (isBusy: boolean) => void;
  onDeleted: () => void;
}

function ConfirmationForm({ target, isBusy, setIsBusy, onDeleted }: ConfirmationFormProps) {
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const isConfirmed = typed.trim() === target.name;
  const content = listDeletedContent(target.counts);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!isConfirmed || isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      await deleteProject(target.id);
      onDeleted();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to delete project'));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-4">
      <AlertDialog.Description className="text-sm text-muted-foreground">
        {content.length === 0
          ? 'This permanently deletes the project. It is empty.'
          : 'This permanently deletes the project and everything in it. This cannot be undone:'}
      </AlertDialog.Description>
      {content.length > 0 && (
        <ul aria-label="Content that will be deleted" className="grid list-disc gap-x-4 pl-5 text-sm sm:grid-cols-2">
          {content.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
      <div>
        <label htmlFor="delete-project-name" className="block text-sm">
          Type <strong className="[overflow-wrap:anywhere]">{target.name}</strong> to confirm
        </label>
        <input id="delete-project-name" value={typed} onChange={(event) => setTyped(event.target.value)} className={inputClass} autoComplete="off" />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <AlertDialog.Cancel asChild>
          <Button type="button" variant="outline" disabled={isBusy}>
            Cancel
          </Button>
        </AlertDialog.Cancel>
        <Button type="submit" variant="destructive" disabled={!isConfirmed || isBusy}>
          {isBusy && <Loader2 className="animate-spin" aria-hidden="true" />}
          Delete Project
        </Button>
      </div>
    </form>
  );
}
