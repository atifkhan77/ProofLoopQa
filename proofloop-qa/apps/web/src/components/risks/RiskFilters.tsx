import type { FormEvent } from 'react';
import { Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { RiskQuery } from '@/lib/api/risks';
import type { Module } from '@/lib/api/projects';
import { SelectField } from './FormField';
import { ACTIVE_STATUSES, inputClass, LEVEL_LABEL, LEVELS, STATUS_LABEL, STATUSES } from './risk-display';

interface RiskFiltersProps {
  query: RiskQuery;
  modules: Module[];
  requirementLabel: string | null;
  onChange: (changes: RiskQuery) => void;
  onClear: () => void;
}

/** Filters set from the analysis view; they have no control of their own. */
function describeDrillDown({ probability, impact, requirementId }: RiskQuery, requirementLabel: string | null) {
  return [
    probability && `Probability ${probability}`,
    impact && `Impact ${impact}`,
    requirementId && `Requirement ${requirementLabel ?? requirementId}`,
  ]
    .filter(Boolean)
    .join(', ');
}

export default function RiskFilters({ query, modules, requirementLabel, onChange, onClear }: RiskFiltersProps) {
  const drillDown = describeDrillDown(query, requirementLabel);
  const hasFilter = !!(query.q || query.level || query.status || query.moduleId || drillDown);

  const search = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onChange({ q: String(new FormData(event.currentTarget).get('q') ?? '').trim() });
  };

  return (
    <div className="space-y-3" role="group" aria-label="Filter risks">
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr]">
        {/* The key resets the uncontrolled input when the filter changes elsewhere (Clear, Back). */}
        <form key={query.q ?? ''} role="search" onSubmit={search}>
          <label htmlFor="risk-search" className="block text-sm font-medium text-foreground">
            Search
          </label>
          <div className="flex gap-2">
            <input id="risk-search" name="q" type="search" maxLength={100} defaultValue={query.q} placeholder="Title, text or requirement" className={inputClass} />
            <Button type="submit" variant="outline" size="icon" aria-label="Search risks" className="mt-1">
              <Search aria-hidden="true" />
            </Button>
          </div>
        </form>
        <SelectField id="filter-level" label="Level" value={query.level ?? ''} onChange={(e) => onChange({ level: e.target.value })}>
          <option value="">All levels</option>
          {LEVELS.map((level) => (
            <option key={level} value={level}>
              {LEVEL_LABEL[level]}
            </option>
          ))}
        </SelectField>
        <SelectField id="filter-status" label="Status" value={query.status ?? ''} onChange={(e) => onChange({ status: e.target.value })}>
          <option value="">All statuses</option>
          <option value={ACTIVE_STATUSES}>Not closed</option>
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {STATUS_LABEL[status]}
            </option>
          ))}
        </SelectField>
        <SelectField id="filter-module" label="Module" value={query.moduleId ?? ''} onChange={(e) => onChange({ moduleId: e.target.value })}>
          <option value="">All modules</option>
          {modules.map((module) => (
            <option key={module.id} value={module.id}>
              {module.name}
            </option>
          ))}
        </SelectField>
      </div>
      {hasFilter && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-sidebar-foreground">
          {drillDown && <span>Showing: {drillDown}</span>}
          <Button variant="ghost" size="sm" onClick={onClear}>
            <X aria-hidden="true" /> Clear filters
          </Button>
        </div>
      )}
    </div>
  );
}
