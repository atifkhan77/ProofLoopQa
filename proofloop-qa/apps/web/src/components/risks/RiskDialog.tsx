import type { ReactNode } from 'react';
import { Dialog } from 'radix-ui';
import { X } from 'lucide-react';

interface RiskDialogProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/** Modal frame of this module. A click outside does not close it, so typed text is not lost. */
export default function RiskDialog({ title, onClose, children }: RiskDialogProps) {
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
        <Dialog.Content
          aria-describedby={undefined}
          onInteractOutside={(event) => event.preventDefault()}
          className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-border bg-sidebar p-4 shadow-lg sm:p-6"
        >
          <div className="mb-5 flex items-start justify-between gap-4">
            <Dialog.Title className="min-w-0 break-words text-xl font-semibold text-foreground">{title}</Dialog.Title>
            <Dialog.Close aria-label="Close" className="rounded-full p-1 text-sidebar-foreground hover:bg-sidebar-accent">
              <X className="h-5 w-5" aria-hidden="true" />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
