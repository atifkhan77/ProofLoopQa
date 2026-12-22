import { createModule, type Module } from '@/lib/api/projects';
import ModuleFormModal from './ModuleFormModal';

interface CreateModuleModalProps {
  projectId: string;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (module: Module) => void;
}

export default function CreateModuleModal({ projectId, isOpen, onClose, onSuccess }: CreateModuleModalProps) {
  return (
    <ModuleFormModal
      isOpen={isOpen}
      title="Create New Module"
      submitLabel="Create Module"
      fallbackError="Failed to create module"
      onSubmit={async (data) => onSuccess(await createModule(projectId, data))}
      onClose={onClose}
    />
  );
}
