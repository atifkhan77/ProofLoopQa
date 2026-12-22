import { useState, type FormEvent } from 'react';
import { Loader2, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { createInvitation, getInvitations, revokeInvitation, type Invitation, type InvitationStatus } from '@/lib/api/invitations';
import type { UserRole } from '@/lib/api/organization';
import { getApiErrorMessage } from '@/lib/api-error';
import { ROLES, ROLE_LABELS } from './roles';
import { DataTable, ErrorAlert, LoadingBlock, SecretOnce, SectionHeader, StatusBadge } from './SettingsParts';
import { cardClass, cellClass, inputClass, labelClass } from './styles';
import { useResource } from './use-resource';

const STATUS: Record<InvitationStatus, { label: string; tone: 'positive' | 'neutral' | 'negative' }> = {
  PENDING: { label: 'Pending', tone: 'neutral' },
  ACCEPTED: { label: 'Accepted', tone: 'positive' },
  REVOKED: { label: 'Revoked', tone: 'negative' },
  EXPIRED: { label: 'Expired', tone: 'negative' },
};

function InviteForm({ onCreated }: { onCreated: (invitation: { email: string; inviteUrl: string }) => void }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('QA_ENGINEER');
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setIsBusy(true);
    setError(null);
    try {
      onCreated(await createInvitation({ email, role }));
      setEmail('');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to create the invitation'));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className={`${cardClass} space-y-4`} noValidate>
      <div className="grid gap-4 sm:grid-cols-[1fr_14rem_auto] sm:items-end">
        <div>
          <label htmlFor="invite-email" className={labelClass}>
            Email address
          </label>
          <input id="invite-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor="invite-role" className={labelClass}>
            Role
          </label>
          <select id="invite-role" value={role} onChange={(event) => setRole(event.target.value as UserRole)} className={inputClass}>
            {ROLES.map((option) => (
              <option key={option} value={option}>
                {ROLE_LABELS[option]}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" disabled={isBusy}>
          {isBusy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <UserPlus aria-hidden="true" />}
          Create invitation
        </Button>
      </div>
      <ErrorAlert message={error} />
    </form>
  );
}

function InvitationRow({ invitation, onRevoke }: { invitation: Invitation; onRevoke: () => void }) {
  const status = STATUS[invitation.status];
  const sender = invitation.invitedBy;
  return (
    <tr>
      <td className={`${cellClass} font-mono text-xs text-foreground`}>{invitation.email}</td>
      <td className={`${cellClass} text-xs text-sidebar-foreground`}>{ROLE_LABELS[invitation.role]}</td>
      <td className={cellClass}>
        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
      </td>
      <td className={`${cellClass} text-xs text-sidebar-foreground`}>{sender ? `${sender.firstName} ${sender.lastName}` : 'Unknown'}</td>
      <td className={`${cellClass} text-xs text-sidebar-foreground`}>{new Date(invitation.expiresAt).toLocaleString()}</td>
      <td className={cellClass}>
        {invitation.status === 'PENDING' && (
          <Button variant="outline" size="sm" onClick={onRevoke} aria-label={`Revoke invitation for ${invitation.email}`}>
            Revoke
          </Button>
        )}
      </td>
    </tr>
  );
}

export function InvitationsTab() {
  const { data, error, isLoading, reload } = useResource(getInvitations, 'Failed to load invitations');
  const [created, setCreated] = useState<{ email: string; inviteUrl: string } | null>(null);
  const [toRevoke, setToRevoke] = useState<Invitation | null>(null);

  return (
    <div className="space-y-6">
      <SectionHeader title="Invitations">
        Create a personal link and send it yourself. It works once, for 7 days. Inviting the same address again replaces the earlier link.
      </SectionHeader>
      <InviteForm
        onCreated={(invitation) => {
          setCreated(invitation);
          reload();
        }}
      />
      {created && (
        <SecretOnce
          key={created.inviteUrl}
          label={`Invitation link for ${created.email}`}
          value={created.inviteUrl}
          onDismiss={() => setCreated(null)}
        />
      )}
      <ErrorAlert message={error} onRetry={reload} />
      {!data && !error && <LoadingBlock label="Loading invitations" />}
      {data && (
        <DataTable
          label="Invitations"
          columns={['Email', 'Role', 'Status', 'Invited by', 'Expires', 'Actions']}
          isEmpty={data.length === 0}
          emptyText="Nobody has been invited yet."
          isBusy={isLoading}
        >
          {data.map((invitation) => (
            <InvitationRow key={invitation.id} invitation={invitation} onRevoke={() => setToRevoke(invitation)} />
          ))}
        </DataTable>
      )}
      <ConfirmDialog
        open={toRevoke !== null}
        title="Revoke invitation"
        description={`The link sent to ${toRevoke?.email ?? ''} stops working at once.`}
        confirmLabel="Revoke"
        onConfirm={async () => {
          if (toRevoke) await revokeInvitation(toRevoke.id);
          setCreated(null);
          reload();
        }}
        onClose={() => setToRevoke(null)}
      />
    </div>
  );
}
