import { useCallback, useState } from 'react';
import { Tabs } from 'radix-ui';
import { getDatabaseConnection } from '@/lib/api/database-sentinel';
import { getApiErrorMessage } from '@/lib/api-error';
import { selectAllFrom } from './check-display';
import CheckFormDialog from './CheckFormDialog';
import ChecksPanel from './ChecksPanel';
import ConnectionCard from './ConnectionCard';
import { EmptyState, Loading, Notice } from './Notice';
import QueryConsole from './QueryConsole';
import SchemaBrowser from './SchemaBrowser';
import { useLoad } from './use-load';

type Tab = 'console' | 'checks' | 'schema';

const TAB_LABEL: Record<Tab, string> = { console: 'Query console', checks: 'Checks', schema: 'Schema' };
const INITIAL_QUERY = 'SELECT 1 AS sentinel_check, now() AS checked_at';

interface DatabaseWorkspaceProps {
  /** Null while the project has no environment. */
  environmentId: string | null;
  canConfigure: boolean;
  canQuery: boolean;
}

/** Everything that belongs to one environment. Render it with `key={environmentId}`. */
export default function DatabaseWorkspace({ environmentId, canConfigure, canQuery }: DatabaseWorkspaceProps) {
  const [connectionVersion, setConnectionVersion] = useState(0);
  const load = useCallback(async () => (environmentId ? getDatabaseConnection(environmentId) : null), [environmentId]);
  const { data: connection, error, isLoading } = useLoad(load, connectionVersion);
  const [tab, setTab] = useState<Tab>(canQuery ? 'console' : 'checks');
  const [query, setQuery] = useState(INITIAL_QUERY);
  const [isSavingCheck, setIsSavingCheck] = useState(false);
  const hasConnection = !!connection?.hasConnectionString;
  const tabs: Tab[] = canQuery ? ['console', 'checks', 'schema'] : ['checks'];

  return (
    <div className="space-y-4">
      {environmentId && error !== null && <Notice tone="error">{getApiErrorMessage(error, 'Failed to load the connection')}</Notice>}
      {environmentId && !connection && isLoading && <Loading label="Loading connection..." />}
      {connection && (
        <ConnectionCard connection={connection} canConfigure={canConfigure} onChanged={() => setConnectionVersion((current) => current + 1)} />
      )}

      <Tabs.Root value={tab} onValueChange={(value) => setTab(value as Tab)} className="space-y-4">
        <Tabs.List aria-label="Database Sentinel sections" className="flex overflow-x-auto border-b border-border">
          {tabs.map((name) => (
            <Tabs.Trigger
              key={name}
              value={name}
              className="shrink-0 border-b-2 border-transparent px-4 py-2 text-sm font-medium text-sidebar-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-[state=active]:border-primary data-[state=active]:text-foreground"
            >
              {TAB_LABEL[name]}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        {canQuery && (
          // Stays mounted, so the last result survives a look at the schema.
          <Tabs.Content value="console" forceMount className="data-[state=inactive]:hidden">
            <QueryConsole
              environmentId={environmentId}
              hasConnection={hasConnection}
              query={query}
              onQueryChange={setQuery}
              onSaveAsCheck={() => setIsSavingCheck(true)}
            />
          </Tabs.Content>
        )}
        <Tabs.Content value="checks">
          {environmentId ? (
            <ChecksPanel environmentId={environmentId} canEdit={canQuery} hasConnection={hasConnection} />
          ) : (
            <EmptyState>Add an environment to this project to save checks.</EmptyState>
          )}
        </Tabs.Content>
        {canQuery && (
          <Tabs.Content value="schema">
            {environmentId && hasConnection ? (
              <SchemaBrowser
                key={connectionVersion}
                environmentId={environmentId}
                onQueryTable={(table) => {
                  setQuery(selectAllFrom(table));
                  setTab('console');
                }}
              />
            ) : (
              <EmptyState>Configure a target connection to browse its tables.</EmptyState>
            )}
          </Tabs.Content>
        )}
      </Tabs.Root>

      {isSavingCheck && environmentId && (
        <CheckFormDialog
          environmentId={environmentId}
          initial={{ query }}
          onSaved={() => setTab('checks')}
          onClose={() => setIsSavingCheck(false)}
        />
      )}
    </div>
  );
}
