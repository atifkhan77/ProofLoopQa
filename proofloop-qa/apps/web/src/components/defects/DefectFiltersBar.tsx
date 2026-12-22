import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { AGE_BUCKETS, DEFECT_SEVERITIES, DEFECT_STATUSES, type DefectFilters } from '@/lib/api/defects';
import { getProjectMembers, type ProjectMember } from '@/lib/api/projects';
import { getProjectTestCases, type TestCase } from '@/lib/api/test-cases';
import { FIELD, SEVERITY_LABELS, STATUS_LABELS } from './defect-format';
import { DEFECT_FILTER_KEYS, type ParamPatch } from './use-defect-params';

const SEARCH_DEBOUNCE_MS = 300;
const ACTIVE = DEFECT_STATUSES.filter((s) => s !== 'CLOSED').join(',');

type Option = readonly [value: string, label: string];

interface FilterSelectProps {
  label: string;
  value: string | undefined;
  options: readonly Option[];
  onChange: (value: string) => void;
}

function FilterSelect({ label, value = '', options, onChange }: FilterSelectProps) {
  const isListed = value === '' || options.some(([option]) => option === value);
  return (
    <select aria-label={`Filter by ${label}`} value={value} onChange={(e) => onChange(e.target.value)} className={`${FIELD} sm:w-44`}>
      <option value="">Any {label}</option>
      {/* From a shared link: a deactivated user, or several values at once. */}
      {!isListed && <option value={value}>Custom {label}</option>}
      {options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
    </select>
  );
}

interface DefectFiltersBarProps {
  projectId: string;
  filters: DefectFilters;
  onChange: (patch: ParamPatch, options?: { replace?: boolean }) => void;
}

export default function DefectFiltersBar({ projectId, filters, onChange }: DefectFiltersBarProps) {
  const query = filters.q ?? '';
  const [search, setSearch] = useState(query);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [testCases, setTestCases] = useState<TestCase[]>([]);
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => {
    getProjectMembers(projectId).then(setMembers).catch(() => setHasFailed(true));
    getProjectTestCases(projectId).then(setTestCases).catch(() => setHasFailed(true));
  }, [projectId]);

  // Back / forward or "Clear filters" changed the URL. Text still being typed is kept.
  useEffect(() => setSearch((current) => (current.trim() === query ? current : query)), [query]);

  // Search runs on the server: debounce typing, and start again at the first page.
  useEffect(() => {
    if (search.trim() === query) return;
    const timer = setTimeout(() => onChange({ q: search.trim(), page: undefined }, { replace: true }), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search, query, onChange]);

  const set = (key: keyof DefectFilters) => (value: string) => onChange({ [key]: value, page: undefined });
  const people = members.map((m): Option => [m.id, `${m.firstName} ${m.lastName}`]);
  const hasFilters = Object.keys(filters).length > 0;

  return (
    <div role="group" aria-label="Defect filters" className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-sidebar-foreground" aria-hidden="true" />
          <input
            type="search"
            aria-label="Search defects"
            placeholder="Search bugs..."
            maxLength={100}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={`${FIELD} pl-9`}
          />
        </div>
        <FilterSelect
          label="status"
          value={filters.status}
          onChange={set('status')}
          options={[[ACTIVE, 'Active (not closed)'], ...DEFECT_STATUSES.map((s): Option => [s, STATUS_LABELS[s]])]}
        />
        <FilterSelect label="severity" value={filters.severity} onChange={set('severity')} options={DEFECT_SEVERITIES.map((s) => [s, SEVERITY_LABELS[s]])} />
        <FilterSelect label="assignee" value={filters.assigneeId} onChange={set('assigneeId')} options={[['none', 'Unassigned'], ...people]} />
        <FilterSelect label="reporter" value={filters.reporterId} onChange={set('reporterId')} options={people} />
        <FilterSelect
          label="test case"
          value={filters.testCaseId}
          onChange={set('testCaseId')}
          options={[['none', 'No test case'], ...testCases.map((tc): Option => [tc.id, `${tc.tcId} - ${tc.title}`])]}
        />
        <FilterSelect label="age" value={filters.age} onChange={set('age')} options={AGE_BUCKETS.map((bucket) => [bucket, `${bucket} days old`])} />
        {hasFilters && (
          <button
            type="button"
            onClick={() => onChange({ ...Object.fromEntries(DEFECT_FILTER_KEYS.map((key) => [key, undefined])), page: undefined })}
            className="text-sm font-medium text-primary hover:underline"
          >
            Clear filters
          </button>
        )}
      </div>
      {hasFailed && <p className="text-xs text-yellow-500">Some filter options could not be loaded.</p>}
    </div>
  );
}
