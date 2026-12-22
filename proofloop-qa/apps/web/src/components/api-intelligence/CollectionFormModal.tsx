import { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { updateApiCollection, type ApiCollection } from '@/lib/api/api-intelligence';
import { getApiErrorMessage } from '@/lib/api-error';
import Modal, { ErrorNote } from './Modal';
import { fieldClass } from './styles';

interface CollectionFormModalProps {
  collection: ApiCollection;
  onClose: () => void;
  onSaved: (collection: ApiCollection) => void;
}

export default function CollectionFormModal({ collection, onClose, onSaved }: CollectionFormModalProps) {
  const [name, setName] = useState(collection.name);
  const [description, setDescription] = useState(collection.description ?? '');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError('Collection name is required');
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      onSaved(await updateApiCollection(collection.id, { name, description }));
      onClose();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to save the collection'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal title="Edit API Collection" onClose={onClose}>
      <form onSubmit={save} className="space-y-4" noValidate>
        {error && <ErrorNote message={error} />}
        <div>
          <label htmlFor="edit-col-name" className="block text-sm font-medium text-foreground">Collection Name</label>
          <input id="edit-col-name" value={name} onChange={(e) => setName(e.target.value)} className={fieldClass} autoComplete="off" />
        </div>
        <div>
          <label htmlFor="edit-col-desc" className="block text-sm font-medium text-foreground">Description (Optional)</label>
          <textarea id="edit-col-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className={fieldClass} />
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={isSaving}>
            {isSaving && <Loader2 className="animate-spin" aria-hidden="true" />} Save changes
          </Button>
        </div>
      </form>
    </Modal>
  );
}
