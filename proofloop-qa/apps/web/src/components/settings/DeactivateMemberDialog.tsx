import { useState } from 'react';
import { Dialog } from 'radix-ui';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getApiErrorMessage } from '@/lib/api-error';
import type { OrgUser } from '@/lib/api/organization';
import { ErrorAlert } from './SettingsParts';

interface Props {
  member: OrgUser;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}

/** Own dialog instead of ConfirmDialog: the consequences need more than one plain sentence. */
export function DeactivateMemberDialog({ member, onConfirm, onClose }: Props) {
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setIsBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to deactivate user'));
      setIsBusy(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && !isBusy && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 space-y-3 rounded-xl border border-border bg-sidebar p-6 shadow-xl">
          <Dialog.Title className="text-lg font-bold text-foreground">Deactivate Team Member</Dialog.Title>
          <Dialog.Description className="text-sm text-sidebar-foreground">
            Are you sure you want to deactivate{' '}
            <strong className="text-foreground">
              {member.firstName} {member.lastName}
            </strong>{' '}
            (<span className="font-mono text-xs">{member.email}</span>)?
          </Dialog.Description>
          <p className="text-xs text-sidebar-foreground">
            The account is signed out at once and cannot sign in. Its API tokens and open invitations are revoked for good. Defects, test runs
            and audit history are kept, and you can reactivate the account later.
          </p>
          <ErrorAlert message={error} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={onClose} disabled={isBusy}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void confirm()} disabled={isBusy}>
              {isBusy && <Loader2 className="animate-spin" aria-hidden="true" />}
              Confirm Deactivation
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
