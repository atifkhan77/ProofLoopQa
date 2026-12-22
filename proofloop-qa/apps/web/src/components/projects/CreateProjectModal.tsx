import { createProject, type Project } from '@/lib/api/projects';
import ProjectFormModal from './ProjectFormModal';

interface CreateProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (project: Project) => void;
}

export default function CreateProjectModal({ isOpen, onClose, onSuccess }: CreateProjectModalProps) {
  return (
    <ProjectFormModal
      isOpen={isOpen}
      title="Create New Project"
      submitLabel="Create Project"
      fallbackError="Failed to create project"
      onSubmit={async (data) => onSuccess(await createProject(data))}
      onClose={onClose}
    />
  );
}
