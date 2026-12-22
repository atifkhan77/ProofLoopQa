import { Dialog } from 'radix-ui';
import { X, Bug } from 'lucide-react';
import type { Defect } from '@/lib/api/defects';
import DefectForm from './DefectForm';
import type { DefectInitialValues } from './defect-form';
import { useReturnFocus } from './use-return-focus';

interface ManageDefectModalProps {
  projectId: string;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (defect: Defect, isEdit: boolean) => void;
  existingDefect?: Defect | null;
  initialValues?: DefectInitialValues;
}

export default function ManageDefectModal({ projectId, isOpen, onClose, onSuccess, existingDefect, initialValues }: ManageDefectModalProps) {
  const returnFocus = useReturnFocus();

  return (
    <Dialog.Root open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
        <Dialog.Content
          {...returnFocus}
          aria-describedby={undefined}
          onInteractOutside={(event) => event.preventDefault()} // a stray click must not discard the form
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border border-border bg-sidebar p-6 shadow-lg"
        >
          <div className="mb-5 flex shrink-0 items-center justify-between">
            <Dialog.Title className="flex items-center text-xl font-semibold text-foreground">
              <Bug className="mr-2 h-5 w-5 text-red-500" aria-hidden="true" />
              {existingDefect ? `Edit Defect: ${existingDefect.bugId}` : 'Report New Defect'}
            </Dialog.Title>
            <Dialog.Close aria-label="Close" className="rounded-full p-1 text-sidebar-foreground hover:bg-sidebar-accent">
              <X className="h-5 w-5" aria-hidden="true" />
            </Dialog.Close>
          </div>
          <DefectForm projectId={projectId} existingDefect={existingDefect} initialValues={initialValues} onClose={onClose} onSuccess={onSuccess} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
