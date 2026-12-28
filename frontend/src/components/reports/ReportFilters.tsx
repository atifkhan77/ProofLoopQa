import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import type { ReportFilterOptions, ReportQuery } from '@/lib/api/reports';
import { effectiveRange, matchingPreset, PRESET_DAYS, presetRange, timeZoneOptions, todayIn } from './report-dates';

const FIELD =
  'h-9 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary';

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex min-w-36 flex-1 flex-col gap-1 text-xs font-medium text-sidebar-foreground sm:flex-none">
      {label}
      {children}
    </label>
  );
}

interface DateRange {
  from: string;
  to: string;
}

/** Applied on submit: every keystroke in a date field would otherwise load a report. */
function DateRangeForm({ range, onApply }: { range: DateRange; onApply: (range: DateRange) => void }) {
  const [draft, setDraft] = useState(range);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onApply(draft);
  };
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3" aria-label="Date range">
      <Field label="From">
        <input type="date" required max={draft.to} value={draft.from} onChange={(event) => setDraft({ ...draft, from: event.target.value })} className={FIELD} />
      </Field>
      <Field label="To">
        <input type="date" required min={draft.from} value={draft.to} onChange={(event) => setDraft({ ...draft, to: event.target.value })} className={FIELD} />
      </Field>
      <Button type="submit" variant="outline">Apply dates</Button>
    </form>
  );
}

interface OptionSelectProps {
  label: string;
  all: string;
  value: string | undefined;
  options: { id: string; name: string }[];
  onChange: (id: string | undefined) => void;
}

function OptionSelect({ label, all, value, options, onChange }: OptionSelectProps) {
  const isMissing = value !== undefined && !options.some((option) => option.id === value);
  return (
    <Field label={label}>
      <select value={value ?? ''} onChange={(event) => onChange(event.target.value || undefined)} className={`${FIELD} sm:max-w-52`}>
        <option value="">{all}</option>
        {isMissing && <option value={value}>Selected (not listed)</option>}
        {options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
      </select>
    </Field>
  );
}

interface ReportFiltersProps {
  query: ReportQuery & { tz: string };
  options: ReportFilterOptions | undefined;
  onChange: (patch: ReportQuery) => void;
}

export default function ReportFilters({ query, options, onChange }: ReportFiltersProps) {
  const today = todayIn(query.tz);
  const range = effectiveRange(query, today);
  const preset = matchingPreset(range, today);
  const zones = useMemo(() => timeZoneOptions(query.tz), [query.tz]);

  return (
    <div className="report-screen-only space-y-2">
      <div role="group" aria-label="Report filters" className="flex flex-wrap items-end gap-3">
        <Field label="Period">
          <select value={preset ?? ''} onChange={(event) => onChange(presetRange(Number(event.target.value), today))} className={FIELD}>
            {preset === null && <option value="">Custom</option>}
            {PRESET_DAYS.map((days) => <option key={days} value={days}>Last {days} days</option>)}
          </select>
        </Field>
        <DateRangeForm key={`${range.from}/${range.to}`} range={range} onApply={onChange} />
        <Field label="Time zone">
          <select value={query.tz} onChange={(event) => onChange({ tz: event.target.value })} className={`${FIELD} sm:max-w-52`}>
            {zones.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
          </select>
        </Field>
        <OptionSelect label="Module" all="All modules" value={query.moduleId} options={options?.modules ?? []} onChange={(moduleId) => onChange({ moduleId })} />
        <OptionSelect
          label="Test cycle"
          all="All test cycles"
          value={query.testCycleId}
          options={(options?.testCycles ?? []).map(({ id, cycleId, name }) => ({ id, name: `${cycleId} ${name}` }))}
          onChange={(testCycleId) => onChange({ testCycleId })}
        />
      </div>
      {options?.isTestCycleListTruncated && (
        <p className="text-xs text-sidebar-foreground">Only the {options.testCycles.length} newest test cycles can be selected.</p>
      )}
    </div>
  );
}
