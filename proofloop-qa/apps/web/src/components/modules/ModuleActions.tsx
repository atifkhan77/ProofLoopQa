import { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { ErrorAlert } from '@/components/requirements/ModalShell';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { getApiErrorMessage } from '@/lib/api-error';
import { getModule, type Module } from '@/lib/api/projects';
import { deleteModule, getModuleRequirementPage, updateModule } from '@/lib/api/requirements';
import ModuleFormModal from './ModuleFormModal';

interface ModuleActionsProps {
  moduleId: string;
  canDelete: boolean;
  onUpdated: (module: Module) => void;
  onDeleted: () => void;
}

/** Edit and delete buttons of a module. Current values and the requirement count are read when needed. */
export default function ModuleActions({ moduleId, canDelete, onUpdated, onDeleted }: ModuleActionsProps) {
  const [editing, setEditing] = useState<Module | null>(null);
  const [requirementCount, setRequirementCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const prepare = async (action: () => Promise<void>) => {
    try {
      setError(null);
      await action();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load the module'));
    }
  };

  return (
    <>
      <Button variant="outline" onClick={() => void prepare(async () => setEditing(await getModule(moduleId)))}>
        <Pencil aria-hidden="true" /> Edit Module
      </Button>
      {canDelete && (
        <Button
          variant="outline"
          className="text-red-500"
          onClick={() => void prepare(async () => setRequirementCount((await getModuleRequirementPage(moduleId, {}, 1, 0)).total))}
        >
          <Trash2 aria-hidden="true" /> Delete Module
        </Button>
      )}
      {error && <ErrorAlert message={error} />}

      <ModuleFormModal
        isOpen={editing !== null}
        title="Edit Module"
        submitLabel="Save Changes"
        fallbackError="Failed to update module"
        defaultValues={{ name: editing?.name ?? '', description: editing?.description ?? '' }}
        onSubmit={async (data) => onUpdated(await updateModule(moduleId, data))}
        onClose={() => setEditing(null)}
      />
      <ConfirmDialog
        open={requirementCount !== null}
        title="Delete module"
        description={describeDeletion(requirementCount ?? 0)}
        onConfirm={async () => {
          await deleteModule(moduleId, (requirementCount ?? 0) > 0);
          onDeleted();
        }}
        onClose={() => setRequirementCount(null)}
      />
    </>
  );
}

const describeDeletion = (requirementCount: number) =>
  requirementCount === 0
    ? 'This permanently deletes the module. It holds no requirements.'
    : `This permanently deletes the module and its ${requirementCount} requirement(s) with their risks and acceptance criteria. Linked test cases are kept but no longer linked to a requirement.`;
