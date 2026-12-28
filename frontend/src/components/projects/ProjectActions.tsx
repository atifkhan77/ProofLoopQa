import { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { ErrorAlert } from '@/components/requirements/ModalShell';
import { Button } from '@/components/ui/button';
import { getApiErrorMessage } from '@/lib/api-error';
import { getDeletionImpact, updateProject, type Project } from '@/lib/api/projects';
import DeleteProjectDialog, { type DeletionTarget } from './DeleteProjectDialog';
import ProjectFormModal from './ProjectFormModal';

interface ProjectActionsProps {
  project: Project;
  onUpdated: (project: Project) => void;
  onDeleted: () => void;
}

/** Edit and delete buttons for project leads. The counts are read when the dialog opens. */
export default function ProjectActions({ project, onUpdated, onDeleted }: ProjectActionsProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [target, setTarget] = useState<DeletionTarget | null>(null);
  const [error, setError] = useState<string | null>(null);

  const prepareDeletion = async () => {
    try {
      setError(null);
      setTarget({ id: project.id, ...(await getDeletionImpact(project.id)) });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load the project content'));
    }
  };

  return (
    <>
      <Button variant="outline" onClick={() => setIsEditing(true)}>
        <Pencil aria-hidden="true" /> Edit Project
      </Button>
      <Button variant="outline" className="text-red-500" onClick={() => void prepareDeletion()}>
        <Trash2 aria-hidden="true" /> Delete Project
      </Button>
      {error && <ErrorAlert message={error} />}

      <ProjectFormModal
        isOpen={isEditing}
        title="Edit Project"
        submitLabel="Save Changes"
        fallbackError="Failed to update project"
        defaultValues={{ name: project.name, description: project.description ?? '' }}
        onSubmit={async (data) => onUpdated(await updateProject(project.id, data))}
        onClose={() => setIsEditing(false)}
      />
      <DeleteProjectDialog target={target} onDeleted={onDeleted} onClose={() => setTarget(null)} />
    </>
  );
}
