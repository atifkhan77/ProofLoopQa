import { describe, expect, it } from 'vitest';
import { buildAutomation } from '../src/services/reports/automation';
import { buildComparison } from '../src/services/reports/comparison';
import { buildCoverage } from '../src/services/reports/coverage';
import { sectionToCsv } from '../src/services/reports/csv';
import { buildDefects } from '../src/services/reports/defects';
import { DEFINITIONS } from '../src/services/reports/definitions';
import { buildExecution, totalsBySource, type ExecutionRow } from '../src/services/reports/execution';
import type { ProjectReport } from '../src/services/reports/report.service';
import { buildRisks } from '../src/services/reports/risks';
import { REPORT_SECTIONS } from '../src/validations/report.validation';

const latest = { passed: 1, failed: 0, blocked: 1, skipped: 0 };
const flow = { total: 1, opened: 1, closed: 0, previousOpened: 6, previousClosed: 0, closedWithoutDate: 0 };

function report(isFiltered = false, totalRequirements = 1): ProjectReport {
  const rows: ExecutionRow[] = [{ source: 'manual', day: 0, passed: 1, failed: 0, blocked: 1, skipped: 0, passedRuns: 0, failedRuns: 0 }];
  const execution = buildExecution(rows, '2026-01-01', 1, isFiltered);
  const requirementCoverage = buildCoverage({ total: totalRequirements, linked: 1, covered: 1, executed: 0, passing: 0 }, [
    { id: 'r', reqId: 'REQ-1', title: '=HYPERLINK("http://x")', priority: 'HIGH', moduleName: 'Pay, "EU"', testCaseCount: 1, executedCaseCount: 0, passedCaseCount: 0, criticalBugsCount: 0 },
  ]);
  return {
    project: { id: 'p', name: 'Shop' },
    generatedAt: '2026-01-02T00:00:00.000Z',
    period: { from: '2026-01-01', to: '2026-01-01', timeZone: 'UTC', days: 1, previousFrom: '2025-12-31', previousTo: '2025-12-31' },
    filters: { module: null, testCycle: null },
    comparison: buildComparison({ latest, sources: execution.sources }, { latest, sources: totalsBySource([], isFiltered) }, flow),
    summary: { activeDefects: 1, totalTestCases: 0, automatedTestCases: 0 },
    requirementCoverage,
    execution,
    defectDensity: buildDefects([{ moduleId: null, severity: 'HIGH', age: 0, count: 1 }], [], flow),
    automation: buildAutomation([], []),
    risks: buildRisks([]),
    definitions: DEFINITIONS,
  } as unknown as ProjectReport;
}

const linesOf = (csv: string) => csv.replace('\uFEFF', '').trimEnd().split('\r\n');

describe('sectionToCsv', () => {
  it.each(REPORT_SECTIONS)('sectionToCsv_%s_startsWithByteOrderMarkAndHeader', (section) => {
    const csv = sectionToCsv(section, report());

    expect(csv.startsWith('\uFEFF"')).toBe(true);
    expect(csv.endsWith('\r\n')).toBe(true);
  });

  it('sectionToCsv_userText_isEscapedAndCannotBecomeAFormula', () => {
    const [, row] = linesOf(sectionToCsv('coverage', report()));

    expect(row).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(row).toContain('"Pay, ""EU"""');
  });

  it('sectionToCsv_negativeChange_staysANumber', () => {
    expect(sectionToCsv('summary', report())).toContain('"Defects opened",1,6,-5,');
  });

  it('sectionToCsv_noData_isEmptyCellNotZero', () => {
    expect(sectionToCsv('summary', report())).toContain('"Automated tests passed (%)","","","",');
  });

  it('sectionToCsv_cutRequirementList_saysSo', () => {
    expect(sectionToCsv('coverage', report(false, 9))).toContain('"Truncated: the first 1 of 9 requirements"');
    expect(sectionToCsv('coverage', report())).not.toContain('Truncated');
  });

  it('sectionToCsv_execution_hasOneRowPerAvailableSource', () => {
    expect(linesOf(sectionToCsv('execution', report()))).toHaveLength(5);
    expect(linesOf(sectionToCsv('execution', report(true)))[1]).toBe('"2026-01-01","2026-01-01","Manual results recorded",1,0,1,0,2,50,"",""');
  });

  it('sectionToCsv_defects_listsUnassignedSeverity', () => {
    expect(linesOf(sectionToCsv('defects', report()))[1]).toBe('"Module","Unassigned / Ad-hoc",1,0,1,0,0,0,""');
  });
});
