import { describe, expect, it } from 'vitest';
import { findSimilarTitles, lintProject, lintTestCase, similarity, titleTokens, type LintableTestCase } from '../src/services/test-cases/lint';

const testCase = (over: Partial<LintableTestCase> = {}): LintableTestCase => ({
  id: 'a',
  tcId: 'TC-1',
  title: 'Login with a valid password',
  requirementId: 'r',
  steps: [{ stepNumber: 1, action: 'Open the login page', expectedResult: 'The email field is visible' }],
  ...over,
});
const step = (action: string, expectedResult: string) => testCase({ steps: [{ stepNumber: 1, action, expectedResult }] });
const rules = (input: LintableTestCase) => lintTestCase(input).map((hint) => hint.rule);

describe('lintTestCase', () => {
  it('lint_wellDesignedTestCase_hasNoHints', () => {
    expect(rules(testCase())).toEqual([]);
  });

  it('lint_noStepsAndNoRequirement_reportsBoth', () => {
    expect(rules(testCase({ steps: [], requirementId: null }))).toEqual(['NO_STEPS', 'NO_REQUIREMENT']);
  });

  it.each(['', '  ', '-', 'N/A', 'tbd'])('lint_expectedResult %j_isMissing', (expected) => {
    expect(rules(step('Open the login page', expected))).toEqual(['MISSING_EXPECTED_RESULT']);
  });

  it.each([
    ['Login', 'The dashboard is shown'],
    ['Fill in name, email, etc.', 'The form is valid'],
    ['Submit the form', 'Works as expected'],
    ['Submit the form', 'It works'],
    ['Submit the form', 'Success'],
  ])('lint_vagueStep %j / %j_isReported', (action, expected) => {
    expect(rules(step(action, expected))).toEqual(['VAGUE_STEP']);
  });

  it.each([
    ['Submit the form', 'Total is correctly rounded to 2 decimals'],
    ['Submit the form', 'A success message is shown'],
    ['ログインページを開く', 'フォームが表示される'],
  ])('lint_specificStep %j / %j_isNotReported', (action, expected) => {
    expect(rules(step(action, expected))).toEqual([]);
  });

  it('lint_severalAffectedSteps_areListedInOneHint', () => {
    const steps = [1, 2, 3].map((stepNumber) => ({ stepNumber, action: 'Open the page', expectedResult: stepNumber === 2 ? 'Title is shown' : 'ok' }));
    expect(lintTestCase(testCase({ steps }))[0].message).toMatch(/^Steps 1, 3:/);
  });
});

describe('title similarity', () => {
  it('findSimilarTitles_reorderedWordsCaseAndPunctuation_match', () => {
    expect(findSimilarTitles(['User login: valid', 'valid USER login', 'Reset password'])).toEqual([[0, 1]]);
  });

  it('findSimilarTitles_oppositeCases_doNotMatch', () => {
    expect(findSimilarTitles(['Login with valid password', 'Login with invalid password'])).toEqual([]);
  });

  it('findSimilarTitles_titlesWithoutWords_doNotMatch', () => {
    expect(findSimilarTitles(['???', '???'])).toEqual([]);
  });

  it('findSimilarTitles_manyTitles_findsSamePairsAsComparingAll', () => {
    // Deterministic pseudo-random titles over a small vocabulary, so that many are similar.
    let seed = 7;
    const next = (max: number) => (seed = (seed * 16807) % 2147483647) % max;
    const titles = Array.from({ length: 200 }, () => Array.from({ length: 1 + next(7) }, () => `w${next(9)}`).join(' '));
    const sets = titles.map(titleTokens);
    const expected = sets.flatMap((a, i) => sets.flatMap((b, j) => (i < j && similarity(a, b) >= 0.8 ? [`${i}-${j}`] : [])));

    const actual = findSimilarTitles(titles).map(([i, j]) => `${i}-${j}`);

    expect(expected.length).toBeGreaterThan(20);
    expect(actual.sort()).toEqual(expected.sort());
  });

  it('lintProject_similarTitles_eachNamesTheOther', () => {
    const hints = lintProject([testCase(), testCase({ id: 'b', tcId: 'TC-2' }), testCase({ id: 'c', tcId: 'TC-3', title: 'Export report' })]);
    expect(hints.get('a')?.[0]).toMatchObject({ rule: 'DUPLICATE_TITLE', message: expect.stringContaining('TC-2') });
    expect(hints.get('b')?.[0].message).toContain('TC-1');
    expect(hints.has('c')).toBe(false);
  });
});
