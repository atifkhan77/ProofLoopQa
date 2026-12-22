import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import type { RequirementSummary } from '@/lib/api/requirements';
import { Button } from '@/components/ui/button';
import { AUTOMATION_STATUSES, PRIORITIES, TEST_TYPES, optionLabel } from './labels';
import { SORT_OPTIONS, readFilter, readSort } from './list-params';

const SEARCH_DELAY_MS = 300;
const controlClass =
  'h-9 w-full min-w-0 rounded-md border border-border bg-background px-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary';

interface TestCaseFiltersProps {
  params: URLSearchParams;
  tags: { tag: string; count: number }[];
  requirements: RequirementSummary[];
  onChange: (key: string, value: string) => void;
  onClear: () => void;
}

type Option = { value: string; label: string };
const enumOptions = (values: readonly string[]): Option[] => values.map((value) => ({ value, label: optionLabel(value) }));

export default function TestCaseFilters({ params, tags, requirements, onChange, onClear }: TestCaseFiltersProps) {
  const filter = readFilter(params);
  const applied = filter.q ?? '';
  const [search, setSearch] = useState(applied);
  const [lastApplied, setLastApplied] = useState(applied);
  // Back/forward changed the URL: follow it. The trim check keeps a space the user is still typing.
  if (applied !== lastApplied) {
    setLastApplied(applied);
    if (search.trim() !== applied) setSearch(applied);
  }

  // Search after a pause in typing instead of on every key.
  useEffect(() => {
    if (search.trim() === applied) return;
    const timer = setTimeout(() => onChange('q', search.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search, applied, onChange]);

  const select = (key: 'priority' | 'testType' | 'automationStatus' | 'requirementId' | 'tag', label: string, any: string, options: Option[]) => (
    <select aria-label={label} value={filter[key] ?? ''} onChange={(event) => onChange(key, event.target.value)} className={controlClass}>
      <option value="">{any}</option>
      {options.map(({ value, label: text }) => <option key={value} value={value}>{text}</option>)}
    </select>
  );

  return (
    <div role="search" aria-label="Test cases" className="grid grid-cols-2 gap-2 md:grid-cols-4">
      <div className="relative col-span-2">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-sidebar-foreground" aria-hidden="true" />
        <input
          type="search"
          aria-label="Search test cases"
          placeholder="Search ID, title or description"
          maxLength={100}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className={`${controlClass} pl-8`}
        />
      </div>
      {select('priority', 'Filter by priority', 'Any priority', enumOptions(PRIORITIES))}
      {select('testType', 'Filter by type', 'Any type', enumOptions(TEST_TYPES))}
      {select('automationStatus', 'Filter by automation', 'Any automation', enumOptions(AUTOMATION_STATUSES))}
      {select('requirementId', 'Filter by requirement', 'Any requirement', [
        { value: 'none', label: 'Without requirement' },
        ...requirements.map((req) => ({ value: req.id, label: `${req.reqId}: ${req.title}` })),
      ])}
      {select('tag', 'Filter by tag', 'Any tag', tags.map(({ tag, count }) => ({ value: tag, label: `${tag} (${count})` })))}
      <select aria-label="Sort by" value={readSort(params)} onChange={(event) => onChange('sort', event.target.value)} className={controlClass}>
        {SORT_OPTIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
      </select>
      {Object.keys(filter).length > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="justify-self-start"
          onClick={() => {
            setSearch('');
            onClear();
          }}
        >
          Clear filters
        </Button>
      )}
    </div>
  );
}
