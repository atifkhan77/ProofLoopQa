import { useCallback, useState, type FormEvent } from 'react';
import { RUN_STATUSES } from '@/components/automation/run-status';
import { useLoad } from '@/components/risks/use-load';
import ErrorNotice from '@/components/root-cause/ErrorNotice';
import { Button } from '@/components/ui/button';
import { getApiErrorMessage } from '@/lib/api-error';
import { getAutomationProjects, getEnvironments } from '@/lib/api/automation';
import type { EvidenceFilters } from '@/lib/api/evidence';
import type { ParamPatch } from './use-evidence-params';

const ARTIFACT_OPTIONS: Array<[string, string]> = [
  ['any', 'With files'],
  ['screenshot', 'With images'],
  ['video', 'With videos'],
  ['trace', 'With traces'],
  ['text', 'With text files'],
];

interface FilterSelectProps {
  label: string;
  value: string | undefined;
  allLabel: string;
  options: Array<[value: string, label: string]>;
  onChange: (value: string) => void;
}

const FIELD = 'mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground';

function FilterSelect({ label, value, allLabel, options, onChange }: FilterSelectProps) {
  return (
    <label className="text-xs font-medium text-sidebar-foreground">
      {label}
      <select value={value ?? ''} onChange={(event) => onChange(event.target.value)} className={FIELD}>
        <option value="">{allLabel}</option>
        {options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
      </select>
    </label>
  );
}

interface EvidenceFiltersBarProps {
  projectId: string;
  filters: EvidenceFilters;
  hasFilters: boolean;
  onChange: (patch: ParamPatch) => void;
}

export default function EvidenceFiltersBar({ projectId, filters, hasFilters, onChange }: EvidenceFiltersBarProps) {
  const loadOptions = useCallback(() => Promise.all([getAutomationProjects(projectId), getEnvironments(projectId)]), [projectId]);
  const { data, error } = useLoad(loadOptions);
  const [suites, environments] = data ?? [[], []];
  const [search, setSearch] = useState(filters.q ?? '');

  /** A new filter starts on the first page with the newest run. */
  const apply = (patch: ParamPatch) => onChange({ ...patch, page: undefined, run: undefined });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    apply({ q: search.trim() });
  };
  const clear = () => {
    setSearch('');
    apply({ q: undefined, status: undefined, automationProjectId: undefined, environmentId: undefined, artifact: undefined });
  };

  return (
    <div className="space-y-3">
      {error ? <ErrorNotice message={getApiErrorMessage(error, 'Failed to load the filter options')} /> : null}
      <form role="search" onSubmit={submit} className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <label className="text-xs font-medium text-sidebar-foreground">
          Run number
          <input type="search" value={search} maxLength={50} placeholder="RUN-001, then Enter" onChange={(event) => setSearch(event.target.value)} className={FIELD} />
        </label>
        <FilterSelect label="Status" value={filters.status} allLabel="All statuses" options={RUN_STATUSES.map((status) => [status, status])} onChange={(status) => apply({ status })} />
        <FilterSelect label="Suite" value={filters.automationProjectId} allLabel="All suites" options={suites.map((suite) => [suite.id, suite.name])} onChange={(automationProjectId) => apply({ automationProjectId })} />
        <FilterSelect
          label="Environment"
          value={filters.environmentId}
          allLabel="All environments"
          options={[...environments.map((environment): [string, string] => [environment.id, environment.name]), ['none', 'No environment']]}
          onChange={(environmentId) => apply({ environmentId })}
        />
        <FilterSelect label="Files" value={filters.artifact} allLabel="With or without files" options={ARTIFACT_OPTIONS} onChange={(artifact) => apply({ artifact })} />
        <Button type="button" variant="outline" onClick={clear} disabled={!hasFilters && !search}>Clear filters</Button>
      </form>
    </div>
  );
}
