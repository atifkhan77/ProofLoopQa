import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateDrafts } from '../src/services/ai/draft-generation';
import { assessRequirement, summarizeCoverage, type CoverageInput } from '../src/services/ai/coverage';
import { createDuplicateFinder, tokenize, tokenSimilarity } from '../src/services/ai/similarity';
import { generateFromTemplate } from '../src/services/ai/template-generator';
import { boundaryValues, findNumericLimits, statementsOf } from '../src/services/ai/text-analysis';
import { techniqueTag, type RequirementText } from '../src/services/ai/types';
import { generatePlaywrightScript } from '../src/services/llm.service';
import { draftSchema, saveDraftsSchema } from '../src/validations/ai.validation';

const requirement: RequirementText = {
  reqId: 'REQ-1',
  title: 'Display name',
  description: 'Users choose a display name.',
  priority: 'LOW',
  acceptanceCriteria: ['The name has between 3 and 20 characters', 'The name is shown in the header'],
};

describe('findNumericLimits', () => {
  it.each([
    ['between 8 and 64 characters', { min: 8, max: 64, unit: 'characters' }],
    ['8-64 characters', { min: 8, max: 64, unit: 'characters' }],
    ['must not exceed 1,000 items', { max: 1000, unit: 'items' }],
    ['no more than 5 failed attempts', { max: 5, maxInclusive: true, unit: 'failed attempts' }],
    ['must not be less than 18 years', { min: 18, minInclusive: true, unit: 'years' }],
    ['within 120 seconds.', { max: 120, unit: 'seconds' }],
    ['fewer than 10 rows', { max: 10, maxInclusive: false }],
    ['more than 3 users', { min: 3, minInclusive: false }],
    ['12 characters or more', { min: 12, unit: 'characters' }],
    ['a discount of at most 12.5%', { max: 12.5, unit: '%', step: 0.1 }],
  ])('findNumericLimits_with "%s"_readsTheLimit', (text, expected) => {
    const limits = findNumericLimits(text);
    expect(limits).toHaveLength(1);
    expect(limits[0]).toMatchObject(expected);
  });

  it.each(['Released on 2024-12-31', 'See sections 3 and 4', 'Supports OAuth 2 login', 'No numbers'])('findNumericLimits_with "%s"_findsNothing', (text) => {
    expect(findNumericLimits(text)).toEqual([]);
  });

  it('findNumericLimits_withVeryLongDigitRun_staysFast', () => {
    const start = performance.now();
    findNumericLimits(`at most ${'9'.repeat(200_000)}x`);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe('boundaryValues', () => {
  it('boundaryValues_withInclusiveRange_returnsThreeValuesPerBound', () => {
    const [limit] = findNumericLimits('between 3 and 20 characters');
    expect(boundaryValues(limit).map(({ value, isInside }) => [value, isInside])).toEqual([
      ['2 characters', false],
      ['3 characters', true],
      ['4 characters', true],
      ['19 characters', true],
      ['20 characters', true],
      ['21 characters', false],
    ]);
  });

  it('boundaryValues_withExclusiveDecimalLimit_usesTheStatedPrecision', () => {
    const [limit] = findNumericLimits('less than 10.50 euros');
    expect(boundaryValues(limit)).toEqual([
      { value: '10.49 euros', isInside: true },
      { value: '10.50 euros', isInside: false },
      { value: '10.51 euros', isInside: false },
    ]);
  });
});

describe('generateFromTemplate', () => {
  it('generateFromTemplate_withCriteria_derivesCasesFromEachCriterionAndLimit', () => {
    const drafts = generateFromTemplate(requirement);
    expect(drafts.map((draft) => draft.technique)).toEqual(['EQUIVALENCE_PARTITIONING', 'EQUIVALENCE_PARTITIONING', 'BOUNDARY', 'NEGATIVE', 'NEGATIVE']);
    expect(drafts[2].steps).toHaveLength(6);
    expect(new Set(drafts.map((draft) => draft.priority))).toEqual(new Set(['LOW']));
  });

  it('generateFromTemplate_withStateAndSecurityWords_addsThoseTechniques', () => {
    const drafts = generateFromTemplate({ ...requirement, acceptanceCriteria: ['The account is locked after a wrong password'] });
    expect(drafts.map((draft) => draft.technique)).toEqual(['EQUIVALENCE_PARTITIONING', 'NEGATIVE', 'STATE', 'SECURITY']);
  });

  it('generateFromTemplate_withVeryLongText_producesDraftsThatPassTheSaveValidation', () => {
    const drafts = generateFromTemplate({ ...requirement, acceptanceCriteria: ['word '.repeat(5000)] });
    expect(() => saveDraftsSchema.parse({ source: 'TEMPLATE', drafts })).not.toThrow();
  });

  it('statementsOf_withoutCriteria_usesSentencesThenTitle', () => {
    expect(statementsOf({ ...requirement, acceptanceCriteria: [], description: 'First rule. Second rule.' })).toEqual(['First rule.', 'Second rule.']);
    expect(statementsOf({ ...requirement, acceptanceCriteria: [], description: '-' })).toEqual(['Display name']);
  });
});

describe('duplicate detection', () => {
  const existing = { id: 'x', tcId: 'TC-001', title: 'Login fails with an invalid password', tags: [] as string[] };

  it('tokenSimilarity_withEqualDisjointAndEmptySets_returnsOneAndZero', () => {
    expect(tokenSimilarity(tokenize('Invalid passwords'), tokenize('invalid password'))).toBe(1);
    expect(tokenSimilarity(tokenize('login'), tokenize('export'))).toBe(0);
    expect(tokenSimilarity(tokenize(''), tokenize(''))).toBe(0);
  });

  it('findDuplicate_withReworderedTitle_returnsTheMatch', () => {
    const match = createDuplicateFinder([existing])({ title: 'Invalid password: login fails', technique: 'NEGATIVE' });
    expect(match).toEqual({ testCaseId: 'x', tcId: 'TC-001', title: existing.title, similarity: 1 });
  });

  it('findDuplicate_withUnrelatedTitle_returnsNull', () => {
    expect(createDuplicateFinder([existing])({ title: 'Export report as CSV', technique: 'NEGATIVE' })).toBeNull();
  });

  it('findDuplicate_whenExistingCaseIsTaggedWithAnotherTechnique_returnsNull', () => {
    const find = createDuplicateFinder([{ ...existing, tags: [techniqueTag('EQUIVALENCE_PARTITIONING')] }]);
    expect(find({ title: existing.title, technique: 'NEGATIVE' })).toBeNull();
    expect(find({ title: existing.title, technique: 'EQUIVALENCE_PARTITIONING' })?.tcId).toBe('TC-001');
  });
});

describe('coverage', () => {
  const testCase = (title: string, tags: string[] = [], testType = 'UI') => ({ title, description: null, testType, tags });
  const input = (over: Partial<CoverageInput>): CoverageInput => ({
    id: 'r', reqId: 'REQ-1', title: 'Name', description: 'At most 20 characters', businessCriticality: 'LOW', acceptanceCriteria: [], testCases: [], ...over,
  });

  it.each([
    ['no tests', [], 'NO_TESTS'],
    ['one happy path test', [testCase('Save a name')], 'HAPPY_PATH_ONLY'],
    ['a negative test by wording', [testCase('Invalid name is rejected')], null],
    ['a boundary test by tag', [testCase('Save a name', ['boundary'])], null],
    ['a security test by type', [testCase('Save a name', [], 'SECURITY')], null],
  ] as const)('assessRequirement_with %s_returnsTheGap', (_name, testCases, gap) => {
    expect(assessRequirement(input({ testCases: [...testCases] })).gap).toBe(gap);
  });

  it('assessRequirement_withLimitInText_suggestsOnlyMissingRelevantTechniques', () => {
    expect(assessRequirement(input({ testCases: [testCase('Save a name')] })).suggestedTechniques).toEqual(['BOUNDARY', 'NEGATIVE']);
  });

  it('summarizeCoverage_withMixedRequirements_ordersByGapCriticalityAndNumericId', () => {
    const covered = input({ reqId: 'REQ-3', testCases: [testCase('Invalid name')] });
    const result = summarizeCoverage([covered, input({ reqId: 'REQ-10' }), input({ reqId: 'REQ-2' }), input({ reqId: 'REQ-11', businessCriticality: 'CRITICAL' })]);
    expect(result.requirements.map((r) => r.reqId)).toEqual(['REQ-11', 'REQ-2', 'REQ-10', 'REQ-3']);
    expect(result.totals).toEqual({ requirements: 4, withoutTests: 3, happyPathOnly: 0, beyondHappyPath: 1 });
  });
});

describe('draftSchema', () => {
  const valid = { title: 'T', technique: 'NEGATIVE', priority: 'LOW', testType: 'UI', steps: [{ action: 'a', expectedResult: 'b' }] };

  it('draftSchema_withNulCharacter_removesIt', () => {
    expect(draftSchema.parse({ ...valid, title: 'a\0b' }).title).toBe('ab');
  });

  it.each([{ title: ' ' }, { technique: 'OTHER' }, { testType: 'MANUAL' }, { steps: [] }])('draftSchema_with %o_rejects', (change) => {
    expect(draftSchema.safeParse({ ...valid, ...change }).success).toBe(false);
  });
});

describe('generation with a provider', () => {
  let server: http.Server | undefined;
  let prompt = '';

  async function provideAnswer(content: string) {
    server = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => {
        prompt = JSON.parse(raw).messages[1].content;
        res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }));
      });
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    vi.stubEnv('AI_PROVIDER', 'local');
    vi.stubEnv('AI_MODEL', 'fake-model');
    vi.stubEnv('AI_BASE_URL', `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  }

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
    server = undefined;
  });

  const modelCase = { title: 'Empty name', description: '', preconditions: '', technique: 'NEGATIVE', priority: 'LOW', testType: 'UI', steps: [{ action: 'Clear the name', expectedResult: 'Save is refused' }] };

  it('generateDrafts_withValidModelAnswer_labelsItAiAndNumbersSteps', async () => {
    await provideAnswer(JSON.stringify({ testCases: [modelCase] }));
    const result = await generateDrafts(requirement, [], ['Existing title']);
    expect(result).toMatchObject({ source: 'AI', model: 'fake-model', warning: null });
    expect(result.drafts[0].steps[0]).toEqual({ stepNumber: 1, action: 'Clear the name', expectedResult: 'Save is refused' });
    expect(prompt).toContain('Existing title');
    expect(prompt).toContain('between 3 and 20 characters');
  });

  it('generateDrafts_withInvalidModelAnswer_fallsBackToTemplateWithWarning', async () => {
    await provideAnswer(JSON.stringify({ testCases: [{ ...modelCase, testType: 'MANUAL' }] }));
    const result = await generateDrafts(requirement, [], []);
    expect(result).toMatchObject({ source: 'TEMPLATE', model: null });
    expect(result.warning).toMatch(/no usable answer/);
  });

  it('generatePlaywrightScript_withFencedSpec_returnsCodeLabelledAi', async () => {
    await provideAnswer("```ts\nimport { test } from '@playwright/test';\ntest('x', async () => {});\n```");
    const script = await generatePlaywrightScript({ tcId: 'TC-1', title: 'x', description: null, preconditions: null, testData: null, testType: 'UI', steps: [] });
    expect(script).toEqual({ code: "import { test } from '@playwright/test';\ntest('x', async () => {});\n", source: 'AI', model: 'fake-model' });
  });

  it('generatePlaywrightScript_withProseAnswer_returnsTemplateWithWarning', async () => {
    await provideAnswer('I cannot help with that.');
    const script = await generatePlaywrightScript({ tcId: 'TC-1', title: 'x', description: null, preconditions: null, testData: null, testType: 'UI', steps: [] });
    expect(script).toMatchObject({ source: 'TEMPLATE', model: null, warning: expect.stringContaining('not a valid Playwright spec') });
  });
});
