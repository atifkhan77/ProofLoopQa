/**
 * CSV layout of test cases: one row per step. The first row of a test case holds its fields and its
 * first step; every further step is a row in which only the two step columns are filled.
 * Newlines and any other text inside a step therefore need no custom escaping.
 */
import {
  AUTOMATION_STATUSES,
  TEST_CASE_PRIORITIES,
  TEST_TYPES,
  importTestCaseSchema,
  type ImportTestCaseInput,
} from '../../validations/test-case.validation';
import { parseCsv, toCsv, unescapeFormula, type CsvRecord } from './csv';

export const MAX_IMPORT_ROWS = 1000;

const HEADERS = {
  tcId: 'ID',
  title: 'Title',
  description: 'Description',
  preconditions: 'Preconditions',
  testData: 'Test Data',
  priority: 'Priority',
  testType: 'Type',
  automationStatus: 'Automation Status',
  requirement: 'Requirement',
  tags: 'Tags',
  action: 'Step Action',
  expectedResult: 'Expected Result',
} as const;

type Column = keyof typeof HEADERS;
type Cells = Record<Column, string>;
const COLUMNS = Object.keys(HEADERS) as Column[];
const CASE_COLUMNS = COLUMNS.filter((column) => column !== 'action' && column !== 'expectedResult');

export interface ImportError {
  line: number;
  column: string | null;
  message: string;
}

export interface DraftStep {
  line: number;
  action: string;
  expectedResult: string;
}

export interface Draft {
  line: number;
  cells: Cells;
  steps: DraftStep[];
}

export interface ImportRow {
  line: number;
  data: ImportTestCaseInput;
}

export interface ImportContext {
  existingTcIds: ReadonlySet<string>;
  /** Uppercased requirement ID (REQ-001) to database ID. */
  requirements: ReadonlyMap<string, string>;
}

// ---------- Export ----------

export interface ExportableTestCase {
  tcId: string;
  title: string;
  description: string | null;
  preconditions: string | null;
  testData: string | null;
  priority: string;
  testType: string;
  automationStatus: string;
  tags: string[];
  requirement: { reqId: string } | null;
  steps: { action: string; expectedResult: string }[];
}

function toRows(testCase: ExportableTestCase): string[][] {
  const [first, ...rest] = testCase.steps;
  const caseCells = [
    testCase.tcId,
    testCase.title,
    testCase.description ?? '',
    testCase.preconditions ?? '',
    testCase.testData ?? '',
    testCase.priority,
    testCase.testType,
    testCase.automationStatus,
    testCase.requirement?.reqId ?? '',
    testCase.tags.join('; '),
  ];
  return [
    [...caseCells, first?.action ?? '', first?.expectedResult ?? ''],
    ...rest.map((step) => [...caseCells.map(() => ''), step.action, step.expectedResult]),
  ];
}

export const exportTestCasesCsv = (testCases: readonly ExportableTestCase[]): string =>
  toCsv([Object.values(HEADERS), ...testCases.flatMap(toRows)]);

// ---------- Import: file to drafts ----------

const isBlank = (record: CsvRecord) => record.fields.every((field) => field.trim() === '');

/** Position of each column, or the problems with the header row. */
function readHeader(record: CsvRecord): { columns: Column[]; errors: ImportError[] } {
  const errors: ImportError[] = [];
  const columns: Column[] = [];
  for (const field of record.fields) {
    const name = field.trim();
    const column = COLUMNS.find((key) => HEADERS[key].toLowerCase() === name.toLowerCase());
    if (!column) {
      errors.push({ line: record.line, column: null, message: `Unknown column "${name}". Allowed: ${Object.values(HEADERS).join(', ')}` });
    } else if (columns.includes(column)) {
      errors.push({ line: record.line, column: HEADERS[column], message: `Column "${name}" appears twice` });
    } else {
      columns.push(column);
    }
  }
  if (!errors.length && !columns.includes('title')) {
    errors.push({ line: record.line, column: HEADERS.title, message: 'The Title column is missing' });
  }
  return { columns, errors };
}

function readCells(record: CsvRecord, columns: readonly Column[]): Cells {
  const cells = Object.fromEntries(COLUMNS.map((column) => [column, ''])) as Cells;
  columns.forEach((column, index) => {
    cells[column] = unescapeFormula(record.fields[index]).trim();
  });
  return cells;
}

function groupRows(rows: readonly CsvRecord[], columns: readonly Column[]): { drafts: Draft[]; errors: ImportError[] } {
  const drafts: Draft[] = [];
  const errors: ImportError[] = [];
  for (const row of rows) {
    if (row.fields.length !== columns.length) {
      errors.push({ line: row.line, column: null, message: `Expected ${columns.length} columns, found ${row.fields.length}` });
      continue;
    }
    const cells = readCells(row, columns);
    const steps = cells.action || cells.expectedResult ? [{ line: row.line, action: cells.action, expectedResult: cells.expectedResult }] : [];
    if (CASE_COLUMNS.some((column) => cells[column])) {
      drafts.push({ line: row.line, cells, steps });
    } else if (drafts.length) {
      drafts[drafts.length - 1].steps.push(...steps);
    } else {
      errors.push({ line: row.line, column: null, message: 'This step row has no test case above it' });
    }
  }
  return { drafts, errors };
}

/** Reads the file structure. With errors, `drafts` holds the rows that could still be read. */
export function readDrafts(text: string): { drafts: Draft[]; errors: ImportError[] } {
  const fail = (line: number, message: string) => ({ drafts: [], errors: [{ line, column: null, message }] });
  if (text.includes('\uFFFD')) return fail(1, 'The file is not UTF-8 text. In Excel, save it as "CSV UTF-8"');
  const parsed = parseCsv(text);
  if (!parsed.ok) return fail(parsed.line, parsed.message);
  const [headerRecord, ...rows] = parsed.records.filter((record) => !isBlank(record));
  if (!headerRecord) return fail(1, 'The file is empty');
  const header = readHeader(headerRecord);
  if (header.errors.length) return { drafts: [], errors: header.errors };
  if (!rows.length) return fail(headerRecord.line, 'The file has a header but no rows');
  if (rows.length > MAX_IMPORT_ROWS) return fail(rows[MAX_IMPORT_ROWS].line, `The file has ${rows.length} rows; at most ${MAX_IMPORT_ROWS} are allowed`);
  return groupRows(rows, header.columns);
}

// ---------- Import: drafts to validated rows ----------

/** "In Progress" and "in-progress" both mean IN_PROGRESS. */
const enumValue = (cell: string, fallback: string) => (cell ? cell.toUpperCase().replace(/[\s-]+/g, '_') : fallback);

const ENUM_VALUES: Partial<Record<Column, readonly string[]>> = {
  priority: TEST_CASE_PRIORITIES,
  testType: TEST_TYPES,
  automationStatus: AUTOMATION_STATUSES,
};

const toInput = ({ cells, steps }: Draft) => ({
  tcId: cells.tcId,
  title: cells.title,
  description: cells.description,
  preconditions: cells.preconditions,
  testData: cells.testData,
  priority: enumValue(cells.priority, 'MEDIUM'),
  testType: enumValue(cells.testType, 'FUNCTIONAL'),
  automationStatus: enumValue(cells.automationStatus, 'MANUAL'),
  tags: cells.tags.split(';').filter((tag) => tag.trim()),
  steps,
});

/** Line and column of a schema issue such as ["steps", 2, "action"]. */
function locate(draft: Draft, [field, index, stepField]: (string | number)[], message: string): ImportError {
  if (field === 'steps' && typeof index === 'number') {
    return { line: draft.steps[index].line, column: HEADERS[stepField as Column] ?? null, message };
  }
  const allowed = ENUM_VALUES[field as Column];
  return {
    line: draft.line,
    column: HEADERS[field as Column] ?? null,
    message: allowed ? `${message} "${draft.cells[field as Column]}". Use ${allowed.join(', ')}` : message,
  };
}

/** Validates every draft and reports all problems at once, so one correction round is enough. */
export function validateDrafts(drafts: readonly Draft[], context: ImportContext): { rows: ImportRow[]; errors: ImportError[] } {
  const rows: ImportRow[] = [];
  const errors: ImportError[] = [];
  const lineOfId = new Map<string, number>();

  for (const draft of drafts) {
    const found: ImportError[] = [];
    const parsed = importTestCaseSchema.safeParse(toInput(draft));
    if (!parsed.success) found.push(...parsed.error.issues.map((issue) => locate(draft, issue.path as Array<string | number>, issue.message)));

    const tcId = draft.cells.tcId.toUpperCase();
    if (tcId && lineOfId.has(tcId)) {
      found.push({ line: draft.line, column: HEADERS.tcId, message: `${tcId} is already used on line ${lineOfId.get(tcId)}` });
    } else if (tcId && context.existingTcIds.has(tcId)) {
      found.push({ line: draft.line, column: HEADERS.tcId, message: `${tcId} already exists in this project` });
    }
    if (tcId && !lineOfId.has(tcId)) lineOfId.set(tcId, draft.line);

    const reqId = draft.cells.requirement;
    const requirementId = context.requirements.get(reqId.toUpperCase());
    if (reqId && !requirementId) {
      found.push({ line: draft.line, column: HEADERS.requirement, message: `Requirement "${reqId}" does not exist in this project` });
    }

    errors.push(...found);
    if (parsed.success && !found.length) rows.push({ line: draft.line, data: { ...parsed.data, requirementId } });
  }
  return { rows, errors };
}
