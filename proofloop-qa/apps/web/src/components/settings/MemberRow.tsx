import { Loader2, UserCheck, UserX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { OrgUser, UserRole } from '@/lib/api/organization';
import { ROLES, ROLE_LABELS } from './roles';
import { StatusBadge } from './SettingsParts';
import { cellClass } from './styles';

interface Props {
  member: OrgUser;
  isSelf: boolean;
  isBusy: boolean;
  onRoleChange: (role: UserRole) => void;
  onDeactivate: () => void;
  onReactivate: () => void;
}

export function MemberRow({ member, isSelf, isBusy, onRoleChange, onDeactivate, onReactivate }: Props) {
  const name = `${member.firstName} ${member.lastName}`;
  const isDeactivated = !!member.deletedAt;

  return (
    <tr className="hover:bg-sidebar-accent/30">
      <td className={cellClass}>
        <div className="font-medium text-foreground">
          {name} {isSelf && <span className="ml-1 text-xs font-normal text-primary">(You)</span>}
        </div>
        {isDeactivated && <StatusBadge tone="negative">Deactivated</StatusBadge>}
      </td>
      <td className={`${cellClass} font-mono text-xs text-sidebar-foreground`}>{member.email}</td>
      <td className={`${cellClass} text-xs text-sidebar-foreground`}>{new Date(member.createdAt).toLocaleDateString()}</td>
      <td className={cellClass}>
        {isDeactivated ? (
          <span className="text-xs text-sidebar-foreground">{ROLE_LABELS[member.role]}</span>
        ) : (
          <div className="flex items-center gap-2">
            <select
              value={member.role}
              disabled={isBusy}
              onChange={(event) => onRoleChange(event.target.value as UserRole)}
              aria-label={`Change role for ${name}`}
              className="rounded-md border border-border bg-background px-2 py-1 text-xs font-medium text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            >
              {ROLES.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]}
                </option>
              ))}
            </select>
            {isBusy && <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-label="Saving" />}
          </div>
        )}
      </td>
      <td className={cellClass}>
        {isDeactivated ? (
          <Button variant="outline" size="sm" disabled={isBusy} onClick={onReactivate} aria-label={`Reactivate ${name}`}>
            <UserCheck aria-hidden="true" />
            Reactivate
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            disabled={isSelf || isBusy}
            onClick={onDeactivate}
            title={isSelf ? 'You cannot deactivate your own account' : 'Deactivate user'}
            aria-label={`Deactivate ${name}`}
            className="text-red-500 hover:text-red-500"
          >
            <UserX aria-hidden="true" />
            Deactivate
          </Button>
        )}
      </td>
    </tr>
  );
}
