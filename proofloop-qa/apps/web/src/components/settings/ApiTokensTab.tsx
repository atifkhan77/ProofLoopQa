import { useState, type FormEvent } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useAuth } from '@/contexts/auth-context';
import { createApiToken, getApiTokens, revokeApiToken, type ApiToken } from '@/lib/api/api-tokens';
import type { UserRole } from '@/lib/api/organization';
import { getApiErrorMessage } from '@/lib/api-error';
import { canCreateApiToken } from '@/lib/permissions';
import { ROLE_LABELS, rolesUpTo } from './roles';
import { DataTable, ErrorAlert, LoadingBlock, SecretOnce, SectionHeader, StatusBadge } from './SettingsParts';
import { cardClass, cellClass, inputClass, labelClass } from './styles';
import { useResource } from './use-resource';

const EXPIRY_OPTIONS = [
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '365', label: '1 year' },
  { value: '', label: 'No expiry' },
];

const formatDate = (value: string | null, fallback: string) => (value ? new Date(value).toLocaleString() : fallback);

interface SelectFieldProps {
  id: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}

function SelectField({ id, label, value, options, onChange }: SelectFieldProps) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={inputClass}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function CreateTokenForm({ roles, onCreated }: { roles: UserRole[]; onCreated: (token: { name: string; token: string }) => void }) {
  const [name, setName] = useState('');
  const [role, setRole] = useState<UserRole>('VIEWER'); // least privilege unless chosen otherwise
  const [expiry, setExpiry] = useState('90');
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setIsBusy(true);
    setError(null);
    try {
      onCreated(await createApiToken({ name, role, expiresInDays: expiry ? Number(expiry) : null }));
      setName('');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to create the API token'));
    } finally {
      setIsBusy(false);
    }
  };

  const roleOptions = roles.map((option) => ({ value: option, label: ROLE_LABELS[option] }));
  return (
    <form onSubmit={(event) => void submit(event)} className={`${cardClass} space-y-4`} noValidate>
      <div className="grid gap-4 sm:grid-cols-[1fr_12rem_9rem_auto] sm:items-end">
        <div>
          <label htmlFor="token-name" className={labelClass}>
            Token name
          </label>
          <input
            id="token-name"
            value={name}
            maxLength={100}
            placeholder="e.g. GitHub Actions"
            onChange={(event) => setName(event.target.value)}
            className={inputClass}
          />
        </div>
        <SelectField id="token-role" label="Role" value={role} options={roleOptions} onChange={(value) => setRole(value as UserRole)} />
        <SelectField id="token-expiry" label="Expires after" value={expiry} options={EXPIRY_OPTIONS} onChange={setExpiry} />
        <Button type="submit" disabled={isBusy}>
          {isBusy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <KeyRound aria-hidden="true" />}
          Create token
        </Button>
      </div>
      <ErrorAlert message={error} />
    </form>
  );
}

function TokenStatus({ token }: { token: ApiToken }) {
  if (token.revokedAt) return <StatusBadge tone="negative">Revoked</StatusBadge>;
  if (token.expiresAt && new Date(token.expiresAt) <= new Date()) return <StatusBadge tone="negative">Expired</StatusBadge>;
  return <StatusBadge tone="positive">Active</StatusBadge>;
}

function TokenRow({ token, onRevoke }: { token: ApiToken; onRevoke: () => void }) {
  return (
    <tr>
      <td className={cellClass}>
        <div className="font-medium text-foreground">{token.name}</div>
        <div className="font-mono text-xs text-sidebar-foreground">{token.prefix}…</div>
      </td>
      <td className={`${cellClass} text-xs text-sidebar-foreground`}>{ROLE_LABELS[token.role]}</td>
      <td className={`${cellClass} text-xs text-sidebar-foreground`}>
        {token.user.firstName} {token.user.lastName}
      </td>
      <td className={cellClass}>
        <TokenStatus token={token} />
      </td>
      <td className={`${cellClass} text-xs text-sidebar-foreground`}>{formatDate(token.lastUsedAt, 'Never')}</td>
      <td className={`${cellClass} text-xs text-sidebar-foreground`}>{formatDate(token.expiresAt, 'Never')}</td>
      <td className={cellClass}>
        {!token.revokedAt && (
          <Button variant="outline" size="sm" onClick={onRevoke} aria-label={`Revoke token ${token.name}`}>
            Revoke
          </Button>
        )}
      </td>
    </tr>
  );
}

export function ApiTokensTab() {
  const { user } = useAuth();
  const { data, error, isLoading, reload } = useResource(getApiTokens, 'Failed to load API tokens');
  const [created, setCreated] = useState<{ name: string; token: string } | null>(null);
  const [toRevoke, setToRevoke] = useState<ApiToken | null>(null);

  return (
    <div className="space-y-6">
      <SectionHeader title="API tokens">
        For CI pipelines: send <code className="font-mono text-xs">Authorization: Bearer plf_…</code>. A token acts as its owner, never above the
        role chosen here, and cannot manage members, invitations or tokens.
      </SectionHeader>
      {canCreateApiToken(user?.role) ? (
        <CreateTokenForm
          roles={rolesUpTo(user?.role)}
          onCreated={(token) => {
            setCreated(token);
            reload();
          }}
        />
      ) : (
        <p className="text-sm text-sidebar-foreground">Viewers cannot create API tokens. Existing tokens of yours can still be revoked.</p>
      )}
      {created && (
        <SecretOnce key={created.token} label={`API token "${created.name}"`} value={created.token} onDismiss={() => setCreated(null)} />
      )}
      <ErrorAlert message={error} onRetry={reload} />
      {!data && !error && <LoadingBlock label="Loading API tokens" />}
      {data && (
        <DataTable
          label="API tokens"
          columns={['Name', 'Role', 'Owner', 'Status', 'Last used', 'Expires', 'Actions']}
          isEmpty={data.length === 0}
          emptyText="There are no API tokens yet."
          isBusy={isLoading}
        >
          {data.map((token) => (
            <TokenRow key={token.id} token={token} onRevoke={() => setToRevoke(token)} />
          ))}
        </DataTable>
      )}
      <ConfirmDialog
        open={toRevoke !== null}
        title="Revoke API token"
        description={`Pipelines using "${toRevoke?.name ?? ''}" lose access at once. This cannot be undone.`}
        confirmLabel="Revoke"
        onConfirm={async () => {
          if (toRevoke) await revokeApiToken(toRevoke.id);
          setCreated(null);
          reload();
        }}
        onClose={() => setToRevoke(null)}
      />
    </div>
  );
}
