import { ArrowDown, ArrowUp } from 'lucide-react';
import type { Defect, DefectSort } from '@/lib/api/defects';
import { formatDate, fullName, PILL, SEVERITY_STYLES, STATUS_STYLES } from './defect-format';

interface DefectTableProps {
  defects: Defect[];
  sort: DefectSort;
  order: 'asc' | 'desc';
  canEdit: boolean;
  onSort: (sort: DefectSort, order: 'asc' | 'desc') => void;
  onOpen: (defect: Defect) => void;
  onEdit: (defect: Defect) => void;
}

interface SortHeaderProps {
  label: string;
  name: DefectSort;
  active: DefectSort;
  order: 'asc' | 'desc';
  onSort: DefectTableProps['onSort'];
}

/** Dates start with the newest; severity, status and title with their natural first value. */
const firstOrder = (name: DefectSort) => (name === 'createdAt' || name === 'updatedAt' ? 'desc' : 'asc');

function SortHeader({ label, name, active, order, onSort }: SortHeaderProps) {
  const isActive = active === name;
  const Icon = order === 'asc' ? ArrowUp : ArrowDown;
  const next = isActive ? (order === 'asc' ? 'desc' : 'asc') : firstOrder(name);
  return (
    <th scope="col" className="px-4 py-3" aria-sort={isActive ? (order === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => onSort(name, next)} className="inline-flex items-center uppercase tracking-wider hover:text-foreground">
        {label}
        {isActive && <Icon className="ml-1 h-3 w-3" aria-hidden="true" />}
      </button>
    </th>
  );
}

export default function DefectTable({ defects, sort, order, canEdit, onSort, onOpen, onEdit }: DefectTableProps) {
  const header = { active: sort, order, onSort };
  return (
    // `relative`: the sr-only "Actions" header is position:absolute; without a positioned
    // ancestor here it escapes this scroll container and widens the whole page on phones.
    <div className="relative overflow-x-auto rounded-xl border border-border bg-sidebar shadow-sm">
      <table className="min-w-full divide-y divide-border">
        <thead className="bg-sidebar-accent text-left text-xs font-medium uppercase tracking-wider text-sidebar-foreground">
          <tr>
            <SortHeader label="Bug ID & Title" name="title" {...header} />
            <SortHeader label="Severity" name="severity" {...header} />
            <SortHeader label="Status" name="status" {...header} />
            <th scope="col" className="px-4 py-3">Reporter</th>
            <th scope="col" className="px-4 py-3">Assignee</th>
            <SortHeader label="Reported" name="createdAt" {...header} />
            {canEdit && (
              <th scope="col" className="px-4 py-3 text-right">
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-border bg-sidebar text-sm">
          {defects.map((defect) => (
            <tr key={defect.id} className="transition-colors hover:bg-sidebar-accent/50">
              <td className="max-w-sm px-4 py-4 align-top">
                <button type="button" onClick={() => onOpen(defect)} title="Show details" className="font-bold text-foreground hover:underline">
                  {defect.bugId}
                </button>
                <div className="truncate text-sidebar-foreground" title={defect.title}>{defect.title}</div>
              </td>
              <td className="px-4 py-4 align-top">
                <span className={`${PILL} ${SEVERITY_STYLES[defect.severity]}`}>{defect.severity}</span>
              </td>
              <td className="px-4 py-4 align-top">
                <span className={`${PILL} ${STATUS_STYLES[defect.status]}`}>{defect.status.replace('_', ' ')}</span>
              </td>
              <td className="whitespace-nowrap px-4 py-4 align-top text-sidebar-foreground">{fullName(defect.reporter)}</td>
              <td className="whitespace-nowrap px-4 py-4 align-top text-sidebar-foreground">
                {defect.assignee ? fullName(defect.assignee) : <span className="italic opacity-70">Unassigned</span>}
              </td>
              <td className="whitespace-nowrap px-4 py-4 align-top text-sidebar-foreground">{formatDate(defect.createdAt)}</td>
              {canEdit && (
                <td className="px-4 py-4 text-right align-top">
                  {/* Always visible (hover-only controls are unreachable on touch, cf. UI-08). */}
                  <button type="button" onClick={() => onEdit(defect)} aria-label={`Edit ${defect.bugId}`} className="font-medium text-primary hover:underline">
                    Edit
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
