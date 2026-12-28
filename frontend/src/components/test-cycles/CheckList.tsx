import { useId, useState } from 'react';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface CheckListItem {
  id: string;
  code: string;
  label: string;
  hint?: string;
}

interface CheckListProps {
  title: string;
  items: CheckListItem[];
  selected: ReadonlySet<string>;
  onChange: (selected: Set<string>) => void;
  filterPlaceholder: string;
  emptyText: string;
}

/** Filterable multi-selection. "Select all" acts on the filtered rows only. */
export default function CheckList({ title, items, selected, onChange, filterPlaceholder, emptyText }: CheckListProps) {
  const [filter, setFilter] = useState('');
  const titleId = useId();
  const text = filter.trim().toLowerCase();
  const visible = items.filter(({ code, label }) => `${code} ${label}`.toLowerCase().includes(text));
  const allVisibleSelected = visible.length > 0 && visible.every(({ id }) => selected.has(id));

  const setAll = (ids: string[], isSelected: boolean) => {
    const next = new Set(selected);
    for (const id of ids) {
      if (isSelected) next.add(id);
      else next.delete(id);
    }
    onChange(next);
  };

  return (
    <div role="group" aria-labelledby={titleId} className="rounded-lg border border-border bg-sidebar-accent/20 p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-bold text-foreground">
          <span id={titleId}>{title}</span>{' '}
          <span className="font-semibold text-sidebar-foreground">
            {selected.size} of {items.length} selected
          </span>
        </p>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-sidebar-foreground" aria-hidden="true" />
            <input
              type="search"
              aria-label={filterPlaceholder}
              placeholder={filterPlaceholder}
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              // Enter would submit the surrounding form.
              onKeyDown={(event) => event.key === 'Enter' && event.preventDefault()}
              className="w-40 rounded-md border border-border bg-sidebar py-1 pl-8 pr-2 text-xs text-foreground placeholder:text-sidebar-foreground focus:border-primary focus:outline-none sm:w-48"
            />
          </div>
          <Button type="button" size="xs" variant="outline" disabled={visible.length === 0} onClick={() => setAll(visible.map(({ id }) => id), !allVisibleSelected)}>
            {allVisibleSelected ? 'Deselect all' : 'Select all'}
          </Button>
        </div>
      </div>
      {visible.length === 0 ? (
        <p className="py-6 text-center text-xs text-sidebar-foreground">{items.length === 0 ? emptyText : 'Nothing matches the filter.'}</p>
      ) : (
        <ul className="max-h-48 divide-y divide-border/50 overflow-y-auto">
          {visible.map(({ id, code, label, hint }) => (
            <li key={id}>
              <label className="flex cursor-pointer items-center gap-2.5 rounded px-2 py-1.5 text-xs hover:bg-sidebar-accent/50">
                <input type="checkbox" checked={selected.has(id)} onChange={(event) => setAll([id], event.target.checked)} className="h-3.5 w-3.5 shrink-0" />
                <span className="shrink-0 font-mono font-semibold text-foreground">{code}</span>
                <span className="min-w-0 flex-1 truncate text-sidebar-foreground">{label}</span>
                {hint && <span className="shrink-0 text-[11px] text-sidebar-foreground">{hint}</span>}
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
