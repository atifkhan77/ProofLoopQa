import { describe, expect, it } from 'vitest';
import { MAX_IMPORT_ROWS, exportTestCasesCsv, readDrafts, validateDrafts, type ExportableTestCase } from '../src/services/test-cases/csv-format';
import { assignIds } from '../src/services/test-cases/import.service';

const context = { existingTcIds: new Set(['TC-001']), requirements: new Map([['REQ-001', 'req-uuid']]) };

function importText(text: string) {
  const file = readDrafts(text);
  const checked = validateDrafts(file.drafts, context);
  return { rows: checked.rows, errors: [...file.errors, ...checked.errors] };
}

describe('import', () => {
  it('import_stepRowsBelowTestCase_becomeItsSteps', () => {
    const { rows, errors } = importText('ID,Title,Step Action,Expected Result\ntc-9,Login,Open page,Form shown\n,,Submit,Dashboard shown\nTC-10,Other,,\n');
    expect(errors).toEqual([]);
    expect(rows.map(({ data }) => [data.tcId, data.steps?.map((step) => step.action)])).toEqual([
      ['TC-9', ['Open page', 'Submit']],
      ['TC-10', []],
    ]);
  });

  it('import_blankEnums_useFormDefaults', () => {
    const { rows } = importText('Title\nLogin\n');
    expect(rows[0].data).toMatchObject({ tcId: '', priority: 'MEDIUM', testType: 'FUNCTIONAL', automationStatus: 'MANUAL', tags: [] });
  });

  it('import_looseFormatting_isNormalised', () => {
    const { rows, errors } = importText('title,PRIORITY,automation status,Requirement,tags\nLogin,high,In Progress,req-001,Smoke; smoke ; login;\n');
    expect(errors).toEqual([]);
    expect(rows[0].data).toMatchObject({ priority: 'HIGH', automationStatus: 'IN_PROGRESS', requirementId: 'req-uuid', tags: ['smoke', 'login'] });
  });

  it('import_severalBadRows_reportsEveryErrorWithLineAndColumn', () => {
    const { rows, errors } = importText(
      ['ID,Title,Priority,Requirement,Step Action,Expected Result', 'TC-001,A,HIGH,,,', 'TC-5,,URGENT,REQ-404,Open,', 'tc-5,B,LOW,,Open,Shown', ',,,,Click,', 'TC-6,C,LOW,,,'].join('\n'),
    );
    expect(rows.map(({ data }) => data.tcId)).toEqual(['TC-6']);
    expect(errors.map(({ line, column }) => [line, column])).toEqual([
      [2, 'ID'],
      [3, 'Title'],
      [3, 'Priority'],
      [3, 'Expected Result'],
      [3, 'Requirement'],
      [5, 'Expected Result'],
      [4, 'ID'],
    ]);
    expect(errors[2].message).toBe('Invalid priority "URGENT". Use HIGH, MEDIUM, LOW');
  });

  it.each([
    ['empty file', '', 'empty'],
    ['header only', 'Title\n', 'no rows'],
    ['unknown column', 'Title,Owner\na,b', 'Unknown column "Owner"'],
    ['repeated column', 'Title,title\na,b', 'appears twice'],
    ['missing title column', 'ID\na', 'Title column is missing'],
    ['step row first', 'Title,Step Action\n,Open', 'no test case above'],
    ['wrong column count', 'Title,Tags\na', 'Expected 2 columns, found 1'],
    ['broken quotes', 'Title\n"a', 'never closed'],
    ['wrong encoding', 'Title\nCaf\uFFFD', 'not UTF-8'],
  ])('import_%s_isRejected', (_name, text, message) => {
    const { rows, errors } = importText(text);
    expect(rows).toEqual([]);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain(message);
  });

  it('import_rowLimit_allows1000AndRejects1001', () => {
    const file = (count: number) => `Title\n${'a\n'.repeat(count)}`;
    expect(importText(file(MAX_IMPORT_ROWS)).rows).toHaveLength(1000);
    expect(importText(file(MAX_IMPORT_ROWS + 1)).errors[0]).toMatchObject({ line: 1002, message: expect.stringContaining('at most 1000') });
  });

  it('import_blankRowsFromSpreadsheet_areIgnored', () => {
    expect(importText('Title,Tags\na,\n,\n,\n')).toMatchObject({ rows: [{ line: 2 }], errors: [] });
  });
});

describe('export', () => {
  const testCase = (over: Partial<ExportableTestCase>): ExportableTestCase => ({
    tcId: 'TC-2', title: 'T', description: null, preconditions: null, testData: null, priority: 'LOW', testType: 'API',
    automationStatus: 'IN_PROGRESS', tags: [], requirement: null, steps: [], ...over,
  });

  it('export_hostileAndMultilineValues_roundTripThroughImport', () => {
    const steps = [
      { action: '=cmd|calc', expectedResult: "'=kept quote" },
      { action: 'Line 1\nLine 2, "quoted"', expectedResult: '- a\n- b' },
      { action: 'C:\\new => x', expectedResult: '@user' },
    ];
    const source = testCase({ title: '=1+1', description: '+x\n\ny', testData: '-5', preconditions: "it's", tags: ['smoke', 'área 1'], requirement: { reqId: 'REQ-001' }, steps });

    const csv = exportTestCasesCsv([source, testCase({ tcId: 'TC-3' })]);
    const { rows, errors } = importText(csv);

    expect(errors).toEqual([]);
    expect(rows[0].data).toEqual({
      tcId: 'TC-2', title: '=1+1', description: '+x\n\ny', testData: '-5', preconditions: "it's", priority: 'LOW', testType: 'API',
      automationStatus: 'IN_PROGRESS', tags: ['smoke', 'área 1'], requirementId: 'req-uuid', steps,
    });
    expect(rows[1].data).toMatchObject({ tcId: 'TC-3', steps: [] });
  });

  it('export_noCell_startsWithAFormulaCharacter', () => {
    const csv = exportTestCasesCsv([testCase({ title: '=1', testData: '@x', steps: [{ action: '+1', expectedResult: '-1' }] })]);
    expect(csv).not.toMatch(/(^|[,"\n])[=+\-@]/);
  });
});

describe('assignIds', () => {
  it('assignIds_blankIds_continueAfterHighestStoredOrImportedNumber', () => {
    const row = (tcId: string) => ({ line: 1, data: { tcId, title: 't', priority: 'LOW', testType: 'UI', automationStatus: 'MANUAL' } as const });
    const rows = assignIds([row(''), row('TC-012'), row('')], ['TC-003']);
    expect(rows.map(({ data }) => data.tcId)).toEqual(['TC-013', 'TC-012', 'TC-014']);
  });
});
