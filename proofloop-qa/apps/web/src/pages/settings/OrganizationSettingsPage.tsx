import type { ComponentType } from 'react';
import { useSearchParams } from 'react-router';
import { Tabs } from 'radix-ui';
import { ShieldAlert } from 'lucide-react';
import { ApiTokensTab } from '@/components/settings/ApiTokensTab';
import { AuditLogTab } from '@/components/settings/AuditLogTab';
import { InvitationsTab } from '@/components/settings/InvitationsTab';
import { MembersTab } from '@/components/settings/MembersTab';
import { SecurityTab } from '@/components/settings/SecurityTab';
import { useAuth } from '@/contexts/auth-context';
import { canManageOrganization } from '@/lib/permissions';

function AdminOnlyNotice() {
  return (
    <div className="flex h-72 flex-col items-center justify-center text-center">
      <div className="mb-4 rounded-full bg-red-500/10 p-4 text-red-500">
        <ShieldAlert className="h-10 w-10" aria-hidden="true" />
      </div>
      <h2 className="text-xl font-bold text-foreground">Administrator Access Required</h2>
      <p className="mt-2 max-w-md text-sm text-sidebar-foreground">
        Team roster and user management is restricted to Administrators. Please contact an organization Admin if you need access.
      </p>
    </div>
  );
}

interface SettingsTab {
  id: string;
  label: string;
  Content: ComponentType;
}

const API_TOKENS: SettingsTab = { id: 'api-tokens', label: 'API tokens', Content: ApiTokensTab };
const SECURITY: SettingsTab = { id: 'security', label: 'Security', Content: SecurityTab };

const ADMIN_TABS: SettingsTab[] = [
  { id: 'members', label: 'Members', Content: MembersTab },
  { id: 'invitations', label: 'Invitations', Content: InvitationsTab },
  API_TOKENS,
  { id: 'audit-log', label: 'Audit log', Content: AuditLogTab },
  SECURITY,
];
const MEMBER_TABS: SettingsTab[] = [{ id: 'members', label: 'Members', Content: AdminOnlyNotice }, API_TOKENS, SECURITY];

export default function OrganizationSettingsPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabs = canManageOrganization(user?.role) ? ADMIN_TABS : MEMBER_TABS;
  const current = tabs.find((tab) => tab.id === searchParams.get('tab')) ?? tabs[0];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Settings</h1>
        <p className="mt-1 text-sm text-sidebar-foreground">Your organization, its access and your own account.</p>
      </div>

      <Tabs.Root value={current.id} onValueChange={(tab) => setSearchParams({ tab }, { replace: true })}>
        <Tabs.List aria-label="Settings sections" className="mb-6 flex gap-1 overflow-x-auto border-b border-border">
          {tabs.map(({ id, label }) => (
            <Tabs.Trigger
              key={id}
              value={id}
              className="whitespace-nowrap border-b-2 border-transparent px-4 py-2 text-sm font-medium text-sidebar-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary data-[state=active]:border-primary data-[state=active]:text-foreground"
            >
              {label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        {tabs.map(({ id, Content }) => (
          <Tabs.Content key={id} value={id} className="outline-none focus-visible:ring-2 focus-visible:ring-primary">
            <Content />
          </Tabs.Content>
        ))}
      </Tabs.Root>
    </div>
  );
}
