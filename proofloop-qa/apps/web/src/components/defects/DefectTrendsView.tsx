import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Link } from 'react-router';
import { AlertCircle, Loader2 } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { DEFECT_STATUSES, getDefectTrends, type DefectTrends } from '@/lib/api/defects';
import { getApiErrorMessage } from '@/lib/api-error';
import { FIELD, SEVERITY_LABELS } from './defect-format';

const WEEK_OPTIONS = [4, 12, 26, 52];
const ACTIVE = DEFECT_STATUSES.filter((s) => s !== 'CLOSED').join(',');

// Steps chosen per theme and checked for colour blindness and contrast on the card surfaces.
const SERIES_COLORS = '[--viz-1:#257de0] [--viz-2:#f47230] dark:[--viz-1:#338ced] dark:[--viz-2:#e76624]';
const AXIS = { stroke: 'var(--border)', tick: { fill: 'var(--sidebar-foreground)', fontSize: 12 }, tickLine: false } as const;
const TOOLTIP = {
  contentStyle: { backgroundColor: 'var(--popover)', borderColor: 'var(--border)', borderRadius: 8, fontSize: 12 },
  labelStyle: { color: 'var(--popover-foreground)' },
  itemStyle: { color: 'var(--popover-foreground)' },
} as const;

const formatWeek = (isoDate: string) =>
  new Date(`${isoDate}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });

function formatHours(hours: number | null): string {
  if (hours === null) return 'No data';
  return hours < 48 ? `${hours.toFixed(1)} hours` : `${(hours / 24).toFixed(1)} days`;
}

function StatTile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-xl border border-border bg-sidebar p-5 shadow-sm">
      <dt className="text-sm text-sidebar-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold text-foreground">{value}</dd>
      <dd className="mt-1 text-xs text-sidebar-foreground">{note}</dd>
    </div>
  );
}

function ChartCard({ title, subtitle, legend, table, children }: { title: string; subtitle: string; legend?: ReactNode; table: ReactNode; children: ReactElement }) {
  return (
    <section aria-label={title} className="rounded-xl border border-border bg-sidebar p-5 shadow-sm">
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      <p className="text-xs text-sidebar-foreground">{subtitle}</p>
      {legend}
      <div className="mt-4 h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer font-medium text-primary">Show as table</summary>
        <div className="mt-2 max-h-72 overflow-auto">{table}</div>
      </details>
    </section>
  );
}

function DataTable({ head, rows }: { head: string[]; rows: { key: string; cells: ReactNode[] }[] }) {
  return (
    <table className="w-full text-left text-sm text-foreground">
      <thead className="text-xs text-sidebar-foreground">
        <tr>{head.map((name) => <th key={name} scope="col" className="py-1 pr-4 font-medium">{name}</th>)}</tr>
      </thead>
      <tbody className="divide-y divide-border tabular-nums">
        {rows.map(({ key, cells }) => (
          <tr key={key}>{cells.map((cell, index) => <td key={head[index]} className="py-1 pr-4">{cell}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}

function WeeklyChart({ trends }: { trends: DefectTrends }) {
  const series = [
    { key: 'opened', name: 'Opened', color: 'var(--viz-1)' },
    { key: 'closed', name: 'Closed', color: 'var(--viz-2)' },
  ];
  return (
    <ChartCard
      title="Opened and closed per week"
      subtitle="Weeks start on Monday (UTC); the last one is still running. Defects that were reopened do not count as closed."
      legend={
        <ul className="mt-3 flex gap-4 text-xs text-sidebar-foreground">
          {series.map((s) => (
            <li key={s.key} className="flex items-center gap-2">
              <span className="h-0.5 w-4 rounded" style={{ backgroundColor: s.color }} aria-hidden="true" /> {s.name}
            </li>
          ))}
        </ul>
      }
      table={
        <DataTable
          head={['Week of', 'Opened', 'Closed']}
          rows={trends.weekly.map((week) => ({ key: week.weekStart, cells: [formatWeek(week.weekStart), week.opened, week.closed] }))}
        />
      }
    >
      <LineChart data={trends.weekly} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
        <CartesianGrid stroke="var(--border)" vertical={false} />
        <XAxis dataKey="weekStart" tickFormatter={formatWeek} minTickGap={24} {...AXIS} />
        <YAxis allowDecimals={false} {...AXIS} axisLine={false} />
        <Tooltip {...TOOLTIP} labelFormatter={(week) => `Week of ${formatWeek(String(week))}`} />
        {series.map((s) => (
          <Line
            key={s.key}
            dataKey={s.key}
            name={s.name}
            stroke={s.color}
            strokeWidth={2}
            dot={trends.weekly.length === 1 ? { r: 4, fill: s.color } : false} // one point draws no line
            activeDot={{ r: 5, stroke: 'var(--sidebar)', strokeWidth: 2 }}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ChartCard>
  );
}

interface CountChartProps {
  title: string;
  subtitle: string;
  rowHeader: string;
  rows: { label: string; count: number; to: string }[];
}

function CountChart({ title, subtitle, rowHeader, rows }: CountChartProps) {
  return (
    <ChartCard
      title={title}
      subtitle={subtitle}
      table={
        <DataTable
          head={[rowHeader, 'Active defects']}
          rows={rows.map((row) => ({
            key: row.label,
            cells: [<Link key="link" to={row.to} className="text-primary hover:underline">{row.label}</Link>, row.count],
          }))}
        />
      }
    >
      <BarChart data={rows} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
        <CartesianGrid stroke="var(--border)" vertical={false} />
        <XAxis dataKey="label" {...AXIS} />
        <YAxis allowDecimals={false} {...AXIS} axisLine={false} />
        <Tooltip {...TOOLTIP} cursor={{ fill: 'var(--sidebar-accent)' }} />
        <Bar dataKey="count" name="Active defects" fill="var(--viz-1)" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ChartCard>
  );
}

function TrendsContent({ projectId, trends }: { projectId: string; trends: DefectTrends }) {
  const listUrl = (filter: Record<string, string>) => `/projects/${projectId}/defects?${new URLSearchParams({ status: ACTIVE, ...filter })}`;
  const period = `last ${trends.weeks} weeks`;
  return (
    <>
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Active defects" value={String(trends.activeCount)} note="Not closed, regardless of the period" />
        <StatTile label="Closed" value={String(trends.resolvedCount)} note={`In the ${period}`} />
        <StatTile
          label="Mean time to resolve"
          value={formatHours(trends.meanHoursToResolve)}
          note={trends.meanHoursToResolve === null ? `Nothing was closed in the ${period}` : `From report to closing, ${period}`}
        />
        <StatTile label="Reopened" value={String(trends.reopenCount)} note={`Times, on ${trends.reopenedDefects} different defects, ${period}`} />
      </dl>
      {trends.closedWithoutDate > 0 && (
        <p className="text-sm text-sidebar-foreground">
          {trends.closedWithoutDate} closed {trends.closedWithoutDate === 1 ? 'defect has' : 'defects have'} no recorded closing date and
          {trends.closedWithoutDate === 1 ? ' is' : ' are'} not part of the closing figures.
        </p>
      )}
      <WeeklyChart trends={trends} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CountChart
          title="Active defects by severity"
          subtitle="Everything that is not closed"
          rowHeader="Severity"
          rows={trends.openBySeverity.map((row) => ({ label: SEVERITY_LABELS[row.severity], count: row.count, to: listUrl({ severity: row.severity }) }))}
        />
        <CountChart
          title="Age of active defects"
          subtitle="Days since the defect was reported"
          rowHeader="Days"
          rows={trends.ageing.map((row) => ({ label: row.bucket, count: row.count, to: listUrl({ age: row.bucket }) }))}
        />
      </div>
    </>
  );
}

interface DefectTrendsViewProps {
  projectId: string;
  weeks: number;
  onWeeksChange: (weeks: number) => void;
}

export default function DefectTrendsView({ projectId, weeks, onWeeksChange }: DefectTrendsViewProps) {
  const [trends, setTrends] = useState<DefectTrends | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let isCurrent = true;
    setIsLoading(true);
    getDefectTrends(projectId, weeks)
      .then((data) => {
        if (!isCurrent) return;
        setTrends(data);
        setError(null);
      })
      .catch((err) => isCurrent && setError(getApiErrorMessage(err, 'Failed to load trends')))
      .finally(() => isCurrent && setIsLoading(false));
    return () => {
      isCurrent = false;
    };
  }, [projectId, weeks]);

  const hasDefects = trends !== null && (trends.activeCount > 0 || trends.resolvedCount > 0 || trends.closedWithoutDate > 0 || trends.weekly.some((w) => w.opened > 0));

  return (
    <div className={`space-y-6 ${SERIES_COLORS}`}>
      <label className="flex items-center gap-3 text-sm font-medium text-foreground">
        Period
        <select value={weeks} onChange={(e) => onWeeksChange(Number(e.target.value))} className={`${FIELD} max-w-44`}>
          {!WEEK_OPTIONS.includes(weeks) && <option value={weeks}>Last {weeks} weeks</option>}
          {WEEK_OPTIONS.map((option) => <option key={option} value={option}>Last {option} weeks</option>)}
        </select>
      </label>
      {error && (
        <div className="flex items-center space-x-2 rounded-md border border-red-500/20 bg-red-500/10 p-4 text-red-500" role="alert">
          <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="text-sm font-medium">{error}</span>
        </div>
      )}
      {isLoading && !trends && <Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Loading trends" />}
      {!error && trends && !hasDefects && <p className="text-sm text-sidebar-foreground">There are no defects to analyse in this period.</p>}
      {!error && trends && hasDefects && (
        <div className={`space-y-6 transition-opacity ${isLoading ? 'opacity-60' : ''}`}>
          <TrendsContent projectId={projectId} trends={trends} />
        </div>
      )}
    </div>
  );
}
