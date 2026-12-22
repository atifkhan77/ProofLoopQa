import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { RequirementFilters, RequirementPriority, RequirementStatus } from '@/lib/api/requirements';
import { STATUS_LABEL } from './styles';
import { PAGE_SIZE } from './use-requirement-list';

const controlClass = 'rounded-md border border-border bg-background px-3 py-1.5 text-sm text-foreground focus:border-primary focus:outline-none';

interface FilterBarProps {
  filters: RequirementFilters;
  onChange: (change: RequirementFilters) => void;
  /** Given: also offer a module filter. */
  modules?: { id: string; name: string }[];
}

export function RequirementFilterBar({ filters, onChange, modules }: FilterBarProps) {
  return (
    <div role="search" aria-label="Filter requirements" className="flex flex-wrap items-center gap-2">
      <div className="relative w-full sm:w-64">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-sidebar-foreground" aria-hidden="true" />
        <input
          type="search"
          aria-label="Search requirements"
          placeholder="Search requirements..."
          maxLength={100}
          value={filters.q ?? ''}
          onChange={(e) => onChange({ q: e.target.value })}
          className={`${controlClass} w-full pl-9`}
        />
      </div>
      <select aria-label="Filter by status" value={filters.status ?? ''} onChange={(e) => onChange({ status: e.target.value as RequirementStatus | '' })} className={controlClass}>
        <option value="">All statuses</option>
        {Object.entries(STATUS_LABEL).map(([value, label]) => (
          <option key={value} value={value}>{label}</option>
        ))}
      </select>
      <select aria-label="Filter by priority" value={filters.priority ?? ''} onChange={(e) => onChange({ priority: e.target.value as RequirementPriority | '' })} className={controlClass}>
        <option value="">All priorities</option>
        <option value="HIGH">High</option>
        <option value="MEDIUM">Medium</option>
        <option value="LOW">Low</option>
      </select>
      {modules && (
        <select aria-label="Filter by module" value={filters.moduleId ?? ''} onChange={(e) => onChange({ moduleId: e.target.value })} className={`${controlClass} max-w-48`}>
          <option value="">All modules</option>
          {modules.map((module) => (
            <option key={module.id} value={module.id}>{module.name}</option>
          ))}
        </select>
      )}
    </div>
  );
}

/** Hidden while everything fits on one page. */
export function Pager({ page, total, onChange }: { page: number; total: number; onChange: (page: number) => void }) {
  if (total <= PAGE_SIZE) return null;
  const first = page * PAGE_SIZE + 1;
  const last = Math.min(total, first + PAGE_SIZE - 1);
  return (
    <nav aria-label="Requirement pages" className="flex items-center justify-between gap-3 text-sm text-sidebar-foreground">
      <span>{first}-{last} of {total}</span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={page === 0} onClick={() => onChange(page - 1)}>Previous</Button>
        <Button variant="outline" size="sm" disabled={last >= total} onClick={() => onChange(page + 1)}>Next</Button>
      </div>
    </nav>
  );
}
