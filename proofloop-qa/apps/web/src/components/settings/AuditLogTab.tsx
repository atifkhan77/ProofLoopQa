import { useCallback, useState } from 'react';
import { Button } from '@/components/ui/button';
import { getAuditEntityTypes, getAuditLogs, type AuditLogEntry } from '@/lib/api/audit';
import { getOrganizationUsers } from '@/lib/api/organization';
import { getProjects } from '@/lib/api/projects';
import { dayRangeToInstants } from './audit-range';
import { DataTable, ErrorAlert, LoadingBlock, SectionHeader } from './SettingsParts';
import { cardClass, cellClass, inputClass, labelClass } from './styles';
import { useResource } from './use-resource';

const PAGE_SIZE = 25;
const NO_FILTERS = { entityType: '', userId: '', projectId: '', fromDay: '', toDay: '' };
type Filters = typeof NO_FILTERS;

const loadFilterOptions = async () => {
  const [entityTypes, users, projects] = await Promise.all([getAuditEntityTypes(), getOrganizationUsers(true), getProjects()]);
  return {
    entityTypes: entityTypes.map((type) => ({ value: type, label: type })),
    users: users.map((user) => ({ value: user.id, label: `${user.firstName} ${user.lastName} (${user.email})` })),
    projects: projects.map((project) => ({ value: project.id, label: project.name })),
  };
};

interface SelectFilterProps {
  id: string;
  label: string;
  anyLabel: string;
  value: string;
  options?: { value: string; label: string }[];
  onChange: (value: string) => void;
}

function SelectFilter({ id, label, anyLabel, value, options = [], onChange }: SelectFilterProps) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={inputClass}>
        <option value="">{anyLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function DayFilter({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input id={id} type="date" value={value} onChange={(event) => onChange(event.target.value)} className={inputClass} />
    </div>
  );
}

function AuditFilters({ filters, onChange }: { filters: Filters; onChange: (filters: Filters) => void }) {
  const { data, error, reload } = useResource(loadFilterOptions, 'Failed to load the filter choices');
  const field = (key: keyof Filters) => ({ value: filters[key], onChange: (value: string) => onChange({ ...filters, [key]: value }) });

  return (
    <div className={`${cardClass} space-y-4`}>
      <ErrorAlert message={error} onRetry={reload} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <SelectFilter id="audit-type" label="Type" anyLabel="All types" options={data?.entityTypes} {...field('entityType')} />
        <SelectFilter id="audit-user" label="User" anyLabel="All users" options={data?.users} {...field('userId')} />
        <SelectFilter id="audit-project" label="Project" anyLabel="All projects" options={data?.projects} {...field('projectId')} />
        <DayFilter id="audit-from" label="From" {...field('fromDay')} />
        <DayFilter id="audit-to" label="To" {...field('toDay')} />
      </div>
      <Button variant="outline" size="sm" onClick={() => onChange(NO_FILTERS)}>
        Clear filters
      </Button>
    </div>
  );
}

function AuditRow({ entry }: { entry: AuditLogEntry }) {
  return (
    <tr>
      <td className={`${cellClass} whitespace-nowrap text-xs text-sidebar-foreground`}>{new Date(entry.createdAt).toLocaleString()}</td>
      <td className={`${cellClass} text-xs text-foreground`} title={entry.user.email}>
        {entry.user.firstName} {entry.user.lastName}
      </td>
      <td className={`${cellClass} font-mono text-xs text-foreground`}>{entry.action}</td>
      <td className={`${cellClass} text-xs text-sidebar-foreground`}>
        {entry.entityType}
        <div className="font-mono" title={entry.entityId}>
          {entry.entityId.slice(0, 8)}
        </div>
      </td>
      <td className={`${cellClass} text-xs text-sidebar-foreground`}>
        {entry.details ? (
          <details>
            <summary className="cursor-pointer text-primary">Show details</summary>
            <pre className="mt-2 max-w-md whitespace-pre-wrap break-words font-mono">{JSON.stringify(entry.details, null, 2)}</pre>
          </details>
        ) : (
          '–'
        )}
      </td>
    </tr>
  );
}

function Pager({ offset, total, onChange }: { offset: number; total: number; onChange: (offset: number) => void }) {
  const last = Math.min(offset + PAGE_SIZE, total);
  return (
    <nav aria-label="Audit log pages" className="flex items-center justify-between gap-2">
      <p role="status" className="text-sm text-sidebar-foreground">
        {total === 0 ? 'No entries' : `${offset + 1}–${last} of ${total}`}
      </p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={offset === 0} onClick={() => onChange(offset - PAGE_SIZE)}>
          Newer
        </Button>
        <Button variant="outline" size="sm" disabled={last >= total} onClick={() => onChange(offset + PAGE_SIZE)}>
          Older
        </Button>
      </div>
    </nav>
  );
}

export function AuditLogTab() {
  const [filters, setFilters] = useState(NO_FILTERS);
  const [offset, setOffset] = useState(0);
  const load = useCallback(() => {
    const { fromDay, toDay, entityType, userId, projectId } = filters;
    return getAuditLogs({
      entityType: entityType || undefined,
      userId: userId || undefined,
      projectId: projectId || undefined,
      ...dayRangeToInstants(fromDay, toDay),
      limit: PAGE_SIZE,
      offset,
    });
  }, [filters, offset]);
  const { data, error, isLoading, reload } = useResource(load, 'Failed to load the audit log');

  const changeFilters = (next: Filters) => {
    setFilters(next);
    setOffset(0);
  };

  return (
    <div className="space-y-6">
      <SectionHeader title="Audit log">Who changed what, newest first. Entries cannot be edited.</SectionHeader>
      <AuditFilters filters={filters} onChange={changeFilters} />
      <ErrorAlert message={error} onRetry={reload} />
      {!data && !error && <LoadingBlock label="Loading audit log" />}
      {data && !error && (
        <>
          <DataTable
            label="Audit log"
            columns={['Time', 'User', 'Action', 'Object', 'Details']}
            isEmpty={data.entries.length === 0}
            emptyText="No entries match these filters."
            isBusy={isLoading}
          >
            {data.entries.map((entry) => (
              <AuditRow key={entry.id} entry={entry} />
            ))}
          </DataTable>
          <Pager offset={offset} total={data.total} onChange={setOffset} />
        </>
      )}
    </div>
  );
}
