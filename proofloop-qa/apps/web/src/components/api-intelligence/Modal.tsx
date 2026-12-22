import type { ReactNode } from 'react';
import { Dialog } from 'radix-ui';
import { AlertCircle, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ModalProps {
  title: string;
  description?: string;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}

/** Dialog shell: focus trap, Escape and focus return come from Radix. Render it only while open. */
export default function Modal({ title, description, onClose, className, children }: ModalProps) {
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
        <Dialog.Content
          {...(description ? {} : { 'aria-describedby': undefined })}
          className={cn(
            'fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border border-border bg-sidebar p-6 shadow-lg',
            className,
          )}
        >
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <Dialog.Title className="truncate text-lg font-semibold text-foreground">{title}</Dialog.Title>
              {description && <Dialog.Description className="mt-1 text-sm text-sidebar-foreground">{description}</Dialog.Description>}
            </div>
            <Dialog.Close aria-label="Close" className="rounded-full p-1 text-sidebar-foreground hover:bg-sidebar-accent">
              <X className="h-5 w-5" aria-hidden="true" />
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-0.5">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return (
    <div className="flex items-center space-x-2 rounded-md border border-red-500/20 bg-red-500/10 p-3 text-red-500" role="alert">
      <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className="text-sm font-medium">{message}</span>
    </div>
  );
}
