import type { ReactNode } from 'react';
import { Dialog } from 'radix-ui';
import { AlertCircle, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ModalShellProps {
  isOpen: boolean;
  title: string;
  onClose: () => void;
  /** Tailwind max-width class. */
  width?: string;
  children: ReactNode;
}

/** Modal frame: focus trap, Escape, labelled title. Children unmount on close, which resets their state. */
export function ModalShell({ isOpen, title, onClose, width = 'max-w-2xl', children }: ModalShellProps) {
  return (
    <Dialog.Root open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
        <Dialog.Content
          aria-describedby={undefined}
          // A click beside the dialog must not throw away what was typed.
          onInteractOutside={(event) => event.preventDefault()}
          className={cn(
            'fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-border bg-sidebar p-6 shadow-lg',
            width,
          )}
        >
          <div className="mb-5 flex items-start justify-between gap-4">
            <Dialog.Title className="min-w-0 text-xl font-semibold text-foreground [overflow-wrap:anywhere]">{title}</Dialog.Title>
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

export function ErrorAlert({ message }: { message: string }) {
  return (
    <div className="flex items-center space-x-2 rounded-md border border-red-500/20 bg-red-500/10 p-3 text-red-500" role="alert">
      <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className="text-sm font-medium">{message}</span>
    </div>
  );
}
