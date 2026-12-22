import { useCallback, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/auth-context';
import {
  addDefectComment,
  deleteDefectComment,
  editDefectComment,
  getDefectComments,
  type DefectComment,
} from '@/lib/api/defects';
import { getApiErrorMessage } from '@/lib/api-error';
import { canManageDefects } from '@/lib/permissions';
import { FIELD, formatDateTime, fullName } from './defect-format';
import { useItemPages } from './use-item-pages';

const PAGE_SIZE = 50;
const MAX_LENGTH = 5000; // apps/api/src/validations/defect.validation.ts commentSchema

interface CommentEditorProps {
  label: string;
  submitLabel: string;
  initialBody?: string;
  onSubmit: (body: string) => Promise<void>;
  onCancel?: () => void;
}

function CommentEditor({ label, submitLabel, initialBody = '', onSubmit, onCancel }: CommentEditorProps) {
  const [body, setBody] = useState(initialBody);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setError(null);
    try {
      await onSubmit(body.trim());
      setBody('');
    } catch (err) {
      setError(getApiErrorMessage(err, 'The comment could not be saved'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-2">
      <textarea aria-label={label} placeholder={label} rows={3} maxLength={MAX_LENGTH} value={body} onChange={(e) => setBody(e.target.value)} className={FIELD} />
      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
      <div className="flex justify-end gap-2">
        {onCancel && <Button type="button" variant="outline" size="sm" onClick={onCancel}>Cancel</Button>}
        <Button type="submit" size="sm" disabled={isSaving || body.trim() === ''}>{submitLabel}</Button>
      </div>
    </form>
  );
}

interface DefectCommentsProps {
  defectId: string;
  /** Called after every change, so that the history can be reloaded. */
  onChanged: () => void;
}

export default function DefectComments({ defectId, onChanged }: DefectCommentsProps) {
  const { user } = useAuth();
  const load = useCallback((limit: number, offset: number) => getDefectComments(defectId, limit, offset), [defectId]);
  const comments = useItemPages(load, PAGE_SIZE);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<DefectComment | null>(null);
  const canWrite = canManageDefects(user?.role);

  const refresh = async () => {
    await comments.reload();
    onChanged();
  };

  const isAuthor = (comment: DefectComment) => canWrite && comment.authorId === user?.id;

  return (
    <section aria-labelledby="defect-comments-title" className="space-y-4">
      <h3 id="defect-comments-title" className="text-sm font-semibold text-foreground">Comments ({comments.total})</h3>
      {comments.isLoading && <Loader2 className="h-5 w-5 animate-spin text-primary" aria-label="Loading comments" />}
      {comments.hasFailed && <p role="alert" className="text-sm text-red-500">Comments could not be loaded.</p>}
      {!comments.isLoading && !comments.hasFailed && comments.total === 0 && <p className="text-sm text-sidebar-foreground">No comments yet.</p>}

      <ul className="space-y-3">
        {comments.items.map((comment) => (
          <li key={comment.id} className="rounded-md border border-border p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-sidebar-foreground">
              <span>
                <span className="font-semibold text-foreground">{comment.author ? fullName(comment.author) : 'Deleted user'}</span>{' '}
                {formatDateTime(comment.createdAt)}
                {comment.updatedAt !== comment.createdAt && ' (edited)'}
              </span>
              <span className="flex gap-3">
                {isAuthor(comment) && editingId !== comment.id && (
                  <button type="button" onClick={() => setEditingId(comment.id)} className="font-medium text-primary hover:underline">Edit comment</button>
                )}
                {(isAuthor(comment) || user?.role === 'ADMIN') && (
                  <button type="button" onClick={() => setDeleting(comment)} className="font-medium text-red-500 hover:underline">Delete comment</button>
                )}
              </span>
            </div>
            {editingId === comment.id ? (
              <div className="mt-2">
                <CommentEditor
                  label="Edit your comment"
                  submitLabel="Save"
                  initialBody={comment.body}
                  onCancel={() => setEditingId(null)}
                  onSubmit={async (body) => {
                    await editDefectComment(defectId, comment.id, body);
                    setEditingId(null);
                    await refresh();
                  }}
                />
              </div>
            ) : (
              <p className="mt-2 whitespace-pre-wrap break-words text-foreground">{comment.body}</p>
            )}
          </li>
        ))}
      </ul>
      {comments.hasMore && <Button variant="outline" size="sm" onClick={() => void comments.showMore()}>Show more comments</Button>}

      {canWrite && (
        <CommentEditor
          label="Add a comment"
          submitLabel="Comment"
          onSubmit={async (body) => {
            await addDefectComment(defectId, body);
            await refresh();
          }}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title="Delete comment"
        description="The comment is removed for everyone. This cannot be undone."
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await deleteDefectComment(defectId, deleting.id);
          await refresh();
        }}
      />
    </section>
  );
}
