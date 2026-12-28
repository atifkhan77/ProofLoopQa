import { AGE_BUCKETS } from '../defects/ageing';
import { sum } from './numbers';

/** Active defects per module, severity and age, as counted by the database. */
export interface ActiveDefectRow {
  moduleId: string | null;
  severity: string;
  /** Index in AGE_BUCKETS. */
  age: number;
  count: number;
}

export interface DefectFlow {
  total: number;
  opened: number;
  closed: number;
  previousOpened: number;
  previousClosed: number;
  closedWithoutDate: number;
}

export interface ModuleSize {
  id: string;
  name: string;
  requirementCount: number;
  testCaseCount: number;
}

const countOf = (rows: readonly ActiveDefectRow[]) => sum(rows.map((row) => row.count));

function bySeverity(rows: readonly ActiveDefectRow[]) {
  const of = (severity: string) => countOf(rows.filter((row) => row.severity === severity));
  return { activeBugs: countOf(rows), criticalBugs: of('CRITICAL'), highBugs: of('HIGH'), mediumBugs: of('MEDIUM'), lowBugs: of('LOW') };
}

const density = (defects: number, requirements: number): number | null =>
  requirements === 0 ? null : Number((defects / requirements).toFixed(2));

export function buildDefects(rows: readonly ActiveDefectRow[], modules: readonly ModuleSize[], flow: DefectFlow) {
  const toModule = (module: ModuleSize, own: ActiveDefectRow[]) => {
    const counts = bySeverity(own);
    return { ...module, ...counts, density: density(counts.activeBugs, module.requirementCount) };
  };
  const known = new Set(modules.map((module) => module.id));
  const unassigned = rows.filter((row) => row.moduleId === null || !known.has(row.moduleId));
  const perModule = modules.map((module) => toModule(module, rows.filter((row) => row.moduleId === module.id)));
  if (unassigned.length > 0) {
    perModule.push(toModule({ id: 'unassigned', name: 'Unassigned / Ad-hoc', requirementCount: 0, testCaseCount: 0 }, unassigned));
  }
  const { activeBugs, ...severities } = bySeverity(rows);
  return {
    totalActiveBugs: activeBugs,
    ...severities,
    modules: perModule,
    ageing: AGE_BUCKETS.map(({ key }, index) => ({ bucket: key, ...bySeverity(rows.filter((row) => row.age === index)) })),
    opened: flow.opened,
    closed: flow.closed,
    closedWithoutDate: flow.closedWithoutDate,
  };
}

export type DefectReport = ReturnType<typeof buildDefects>;
