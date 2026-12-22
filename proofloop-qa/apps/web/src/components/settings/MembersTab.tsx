import { useCallback, useState } from 'react';
import { Search } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import {
  getOrganizationUsers,
  reactivateUser,
  softDeleteUser,
  updateUserRole,
  type OrgUser,
  type UserRole,
} from '@/lib/api/organization';
import { getApiErrorMessage } from '@/lib/api-error';
import { DeactivateMemberDialog } from './DeactivateMemberDialog';
import { MemberRow } from './MemberRow';
import { ROLE_LABELS } from './roles';
import { DataTable, ErrorAlert, LoadingBlock, SectionHeader, SuccessNote } from './SettingsParts';
import { inputClass } from './styles';
import { useResource } from './use-resource';

const fullName = (member: OrgUser) => `${member.firstName} ${member.lastName}`;

function matches(member: OrgUser, search: string) {
  return `${fullName(member)} ${member.email}`.toLowerCase().includes(search.trim().toLowerCase());
}

function MemberCounts({ members }: { members: OrgUser[] }) {
  const count = (...roles: UserRole[]) => members.filter((member) => roles.includes(member.role)).length;
  const items = [
    ['Active members', members.length],
    ['Administrators', count('ADMIN')],
    ['QA Leads', count('QA_LEAD')],
    ['Engineers & Viewers', count('QA_ENGINEER', 'VIEWER')],
  ] as const;
  return (
    <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
      {items.map(([label, value]) => (
        <div key={label} className="rounded-xl border border-border bg-sidebar p-4 shadow-sm">
          <dt className="text-xs font-medium text-sidebar-foreground">{label}</dt>
          <dd className="mt-2 text-2xl font-bold text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function MembersTab() {
  const { user: currentUser, token, login } = useAuth();
  const load = useCallback(() => getOrganizationUsers(true), []);
  const { data, error: loadError, reload } = useResource(load, 'Failed to load organization users');
  const [search, setSearch] = useState('');
  const [showDeactivated, setShowDeactivated] = useState(false);
  const [memberToDeactivate, setMemberToDeactivate] = useState<OrgUser | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const run = async (member: OrgUser, action: () => Promise<string>, failure: string) => {
    setBusyId(member.id);
    setError(null);
    setSuccess(null);
    try {
      setSuccess(await action());
    } catch (err) {
      setError(getApiErrorMessage(err, failure));
    } finally {
      setBusyId(null);
      reload();
    }
  };

  const changeRole = (member: OrgUser, role: UserRole) =>
    run(
      member,
      async () => {
        await updateUserRole(member.id, role);
        // The open session must follow at once, e.g. hide what a former admin can no longer do.
        if (currentUser && token && member.id === currentUser.id) login(token, { ...currentUser, role });
        return `Role for ${fullName(member)} updated to ${ROLE_LABELS[role]}`;
      },
      'Failed to update user role',
    );

  const reactivate = (member: OrgUser) =>
    run(
      member,
      async () => {
        await reactivateUser(member.id);
        return `User ${fullName(member)} reactivated. They can sign in with their previous password.`;
      },
      'Failed to reactivate user',
    );

  const deactivate = async (member: OrgUser) => {
    await softDeleteUser(member.id);
    setError(null);
    setSuccess(`User ${fullName(member)} deactivated successfully`);
    setMemberToDeactivate(null);
    reload();
  };

  if (!data) return loadError ? <ErrorAlert message={loadError} onRetry={reload} /> : <LoadingBlock label="Loading team members" />;

  const active = data.filter((member) => !member.deletedAt);
  const visible = (showDeactivated ? data : active).filter((member) => matches(member, search));

  return (
    <div className="space-y-6">
      <SectionHeader title="Team Roster">Assign roles, and deactivate or reactivate accounts.</SectionHeader>
      <MemberCounts members={active} />
      <ErrorAlert message={error ?? loadError} />
      <SuccessNote message={success} />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full max-w-sm">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-sidebar-foreground" aria-hidden="true" />
          <input
            type="search"
            placeholder="Search by name or email..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Search team members"
            className={`${inputClass} pl-9`}
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="checkbox" checked={showDeactivated} onChange={(event) => setShowDeactivated(event.target.checked)} />
          Show deactivated ({data.length - active.length})
        </label>
      </div>

      <DataTable
        label="Team members"
        columns={['User', 'Email', 'Joined', 'Role', 'Actions']}
        isEmpty={visible.length === 0}
        emptyText="No team members found matching your search."
      >
        {visible.map((member) => (
          <MemberRow
            key={member.id}
            member={member}
            isSelf={member.id === currentUser?.id}
            isBusy={busyId === member.id}
            onRoleChange={(role) => void changeRole(member, role)}
            onDeactivate={() => setMemberToDeactivate(member)}
            onReactivate={() => void reactivate(member)}
          />
        ))}
      </DataTable>

      {memberToDeactivate && (
        <DeactivateMemberDialog
          member={memberToDeactivate}
          onConfirm={() => deactivate(memberToDeactivate)}
          onClose={() => setMemberToDeactivate(null)}
        />
      )}
    </div>
  );
}
