import type { ReportSection } from '../../validations/report.validation';
import { csvCell } from '../defects/csv';
import { SOURCES, type Source } from './execution';
import type { ProjectReport } from './report.service';

type Cell = string | number | null;

/** Numbers skip the formula guard: it would turn a change of -5 into the text '-5. */
const toCell = (value: Cell) => (typeof value === 'number' ? String(value) : csvCell(value));
const toLine = (cells: readonly Cell[]) => `${cells.map(toCell).join(',')}\r\n`;

const SOURCE_NAMES: Record<Source, string> = {
  manual: 'Manual results recorded',
  automation: 'Automated tests',
  apiCollection: 'API collection runs',
  apiAdhoc: 'Single API requests',
};

function summaryRows({ project, period, filters, generatedAt, summary, comparison, requirementCoverage: coverage, definitions }: ProjectReport): Cell[][] {
  const current = (definition: keyof typeof definitions, value: Cell) => [definitions[definition].name, value, null, null, definitions[definition].text];
  return [
    ['Metric', 'Value', 'Previous period', 'Change', 'Definition'],
    ['Project', project.name, null, null, null],
    ['Period', `${period.from} to ${period.to}`, `${period.previousFrom} to ${period.previousTo}`, null, `Days in ${period.timeZone}, first and last included`],
    ['Generated at', generatedAt, null, null, null],
    ['Module', filters.module?.name ?? 'All', null, null, null],
    ['Test cycle', filters.testCycle?.name ?? 'All', null, null, null],
    ...comparison.map((metric): Cell[] => [
      metric.unit === 'points' ? `${metric.name} (%)` : metric.name, metric.current, metric.previous, metric.change, definitions[metric.definition].text,
    ]),
    ['Requirements', coverage.totalRequirements, null, null, null],
    current('coverage', coverage.coveredRequirements),
    current('linked', coverage.withTestCase.count),
    current('executed', coverage.executed.count),
    current('passing', coverage.passing.count),
    current('activeDefects', summary.activeDefects),
    ['Test cases', summary.totalTestCases, null, null, null],
    current('automationRate', summary.automatedTestCases),
  ];
}

const coverageRows = ({ requirementCoverage }: ProjectReport): Cell[][] => [
  ['Requirement ID', 'Title', 'Module', 'Priority', 'Test cases', 'Executed test cases', 'Passed test cases', 'Active critical defects', 'Covered', 'Executed', 'Passing'],
  ...requirementCoverage.requirements.map((r): Cell[] => [
    r.reqId, r.title, r.moduleName, r.priority, r.testCaseCount, r.executedCaseCount, r.passedCaseCount, r.criticalBugsCount,
    r.isCovered ? 'Yes' : 'No', r.isExecuted ? 'Yes' : 'No', r.isPassing ? 'Yes' : 'No',
  ]),
  ...(requirementCoverage.isTruncated
    ? [[`Truncated: the first ${requirementCoverage.requirements.length} of ${requirementCoverage.totalRequirements} requirements`]]
    : []),
];

const executionRows = ({ execution }: ProjectReport): Cell[][] => [
  ['From', 'To', 'Source', 'Passed', 'Failed', 'Blocked', 'Skipped', 'Total', 'Share passed (%)', 'Passed runs', 'Failed runs'],
  ...execution.buckets.flatMap((bucket) =>
    SOURCES.flatMap((source): Cell[][] => {
      const totals = bucket.sources[source];
      if (!totals) return [];
      const { passed, failed, blocked, skipped, total, passRate, runs } = totals;
      return [[bucket.from, bucket.to, SOURCE_NAMES[source], passed, failed, blocked, skipped, total, passRate, runs?.passed ?? null, runs?.failed ?? null]];
    }),
  ),
];

const defectRows = ({ defectDensity }: ProjectReport): Cell[][] => {
  type Counts = Pick<(typeof defectDensity.modules)[number], 'activeBugs' | 'criticalBugs' | 'highBugs' | 'mediumBugs' | 'lowBugs'>;
  const counts = (row: Counts) => [row.activeBugs, row.criticalBugs, row.highBugs, row.mediumBugs, row.lowBugs];
  return [
    ['Group', 'Name', 'Active defects', 'Critical', 'High', 'Medium', 'Low', 'Requirements', 'Defects per requirement'],
    ...defectDensity.modules.map((module): Cell[] => ['Module', module.name, ...counts(module), module.requirementCount, module.density]),
    ...defectDensity.ageing.map((age): Cell[] => ['Age', `${age.bucket} days`, ...counts(age), null, null]),
  ];
};

const automationRows = ({ automation }: ProjectReport): Cell[][] => [
  ['Module', 'Test cases', 'Automated', 'In progress', 'Manual', 'Automated (%)'],
  ...automation.modules.map((m): Cell[] => [m.name, m.total, m.automated, m.inProgress, m.manual, m.rate]),
];

const riskRows = ({ risks }: ProjectReport): Cell[][] => [
  ['Requirement ID', 'Title', 'Module', 'Business criticality', 'Active risks', 'Highest score', 'Highest level', 'Exposure', 'Test cases', 'Failing test cases'],
  ...(risks ? [] : [['Not available: the risk register is too large to rank here']]),
  ...(risks?.requirements ?? []).map((r): Cell[] => [
    r.reqId, r.title, r.module.name, r.businessCriticality, r.activeRisks, r.highestScore, r.highestLevel, r.exposure, r.testCases, r.failingTestCases,
  ]),
];

const ROWS: Record<ReportSection, (report: ProjectReport) => Cell[][]> = {
  summary: summaryRows,
  coverage: coverageRows,
  execution: executionRows,
  defects: defectRows,
  automation: automationRows,
  risks: riskRows,
};

/** The byte order mark makes Excel read the file as UTF-8. */
export const sectionToCsv = (section: ReportSection, report: ProjectReport): string => `\uFEFF${ROWS[section](report).map(toLine).join('')}`;
