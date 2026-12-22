import { describe, expect, it, vi } from 'vitest';
import { analyseDefect, analyseRun, MAX_STORED_FAILURES } from '../src/services/root-cause/analysis';
import { classifyText } from '../src/services/root-cause/classifier';
import { clusterFailures, digestRun, type RunRow } from '../src/services/root-cause/clusters';
import { compareRuns, type ComparableRun } from '../src/services/root-cause/comparison';
import { buildModelInput, refineWithAi } from '../src/services/root-cause/refinement';
import { collectFailures, parsePlaywrightLog } from '../src/services/root-cause/run-failures';
import { maskForModel, maskSecrets } from '../src/services/root-cause/secrets';
import { normaliseMessage } from '../src/services/root-cause/signature';
import { cleanTerminalText, cutEnd, cutStart } from '../src/services/root-cause/text';
import { analysisSchema, type Category, type Confidence } from '../src/services/root-cause/types';

const ESC = '\u001b';

const MISSING_ELEMENT = `Error: expect(locator).toBeVisible() failed

Locator:  getByRole('heading', { name: 'Welcome' })
Expected: visible
Received: <element(s) not found>
Timeout:  5000ms

Call log:
  - Expect "toBeVisible" with timeout 5000ms
  - waiting for getByRole('heading', { name: 'Welcome' })`;

const CLICK_TIMEOUT = `Test timeout of 30000ms exceeded.

Error: locator.click: Test timeout of 30000ms exceeded.
Call log:
  - waiting for getByRole('button', { name: 'Pay' })`;

const WRONG_TEXT = `Error: expect(locator).toHaveText(expected) failed

Locator:  getByTestId('total')
Expected string: "42.00"
Received string: "41.00"`;

const REFUSED = 'Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:5173/login\nCall log:\n  - navigating to "http://localhost:5173/login", waiting until "load"';

const LIST_REPORT = `[runner] Starting sandbox mcr.microsoft.com/playwright:v1.61.0
Running 2 tests using 1 worker
  ✘  1 [chromium] › tests/login.spec.ts:12:5 › Login › works (5.1s)

  1) [chromium] › tests/login.spec.ts:12:5 › Login › works ────────────────

    ${MISSING_ELEMENT.split('\n').join('\n    ')}

      12 |   await expect(page.getByRole('heading')).toBeVisible();
        at /work/repo/tests/login.spec.ts:12:20

    Retry #1 ───────────────────────

    Error: second attempt

  1 failed
    [chromium] › tests/login.spec.ts:12:5 › Login › works
  1 passed (12.0s)
[runner] Sandbox exited with code 1 after 14s`;

describe('classifyText', () => {
  it.each<[string, string, Category, Confidence]>([
    ['missingElement', MISSING_ELEMENT, 'LOCATOR_NOT_FOUND', 'HIGH'],
    ['clickOnAbsentButton', CLICK_TIMEOUT, 'LOCATOR_NOT_FOUND', 'HIGH'],
    ['buttonFoundButDisabled', `${CLICK_TIMEOUT}\n  - locator resolved to <button disabled>Pay</button>\n  - element is not enabled`, 'TIMEOUT', 'HIGH'],
    ['wrongText', WRONG_TEXT, 'ASSERTION_MISMATCH', 'HIGH'],
    ['ambiguousLocator', "Error: locator.click: Error: strict mode violation: getByRole('button') resolved to 2 elements:", 'STRICT_MODE_VIOLATION', 'HIGH'],
    ['refusedConnection', REFUSED, 'NETWORK', 'HIGH'],
    ['slowNavigation', 'TimeoutError: page.goto: Timeout 30000ms exceeded.', 'NETWORK', 'MEDIUM'],
    ['unknownHost', 'Error: getaddrinfo ENOTFOUND staging.example.test', 'DNS_TLS', 'HIGH'],
    ['expiredCertificate', 'page.goto: net::ERR_CERT_DATE_INVALID at https://example.test/', 'DNS_TLS', 'HIGH'],
    ['statusAssertion500', 'Error: expect(received).toBe(expected) // Object.is equality\n\nExpected: 200\nReceived: 500', 'HTTP_SERVER_ERROR', 'MEDIUM'],
    ['statusAssertion401', 'Error: expect(received).toBe(expected)\n\nExpected: 200\nReceived: 401', 'AUTHENTICATION', 'MEDIUM'],
    ['notOkResponse', 'Error: expect(response).toBeOK() failed\nCall log:\n  - → GET http://x/api\n  - ← 404 Not Found', 'HTTP_CLIENT_ERROR', 'HIGH'],
    ['numbersThatAreNoStatus', 'Error: expect(received).toBe(expected)\n\nExpected: 12\nReceived: 500', 'ASSERTION_MISMATCH', 'HIGH'],
    ['typeError', "TypeError: Cannot read properties of undefined (reading 'id')", 'SCRIPT_ERROR', 'HIGH'],
    ['missingModule', "Error: Cannot find module '@acme/fixtures'", 'DEPENDENCY', 'HIGH'],
    ['missingBrowser', "browserType.launch: Executable doesn't exist at /ms-playwright/chromium-1187/chrome", 'DEPENDENCY', 'HIGH'],
    ['crashedPage', 'Error: page.click: Page crashed', 'BROWSER_CRASH', 'HIGH'],
    ['heapLimit', 'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory', 'OUT_OF_MEMORY', 'HIGH'],
    ['nothingKnown', 'Error: the moon is in the wrong phase', 'UNKNOWN', 'LOW'],
  ])('classifyText_%s_isRecognised', (_name, message, category, confidence) => {
    expect(classifyText(message, 'TEST_ERROR')).toMatchObject({ category, confidence });
  });

  it('classifyText_sameTextFromWeakerSource_lowersTheConfidence', () => {
    expect(classifyText(REFUSED, 'LOG').confidence).toBe('MEDIUM');
    expect(classifyText('Checkout ends in a timeout', 'DEFECT')).toMatchObject({ category: 'TIMEOUT', confidence: 'LOW' });
  });

  it('classifyText_anyMatch_quotesLinesOfTheInput', () => {
    const { excerpt } = classifyText(MISSING_ELEMENT, 'TEST_ERROR');

    const quoted = excerpt.split('\n').filter((line) => line !== '[...]');
    expect(quoted.every((line) => MISSING_ELEMENT.includes(line.trim()))).toBe(true);
    expect(excerpt).toContain('<element(s) not found>');
  });
});

describe('parsePlaywrightLog', () => {
  it('listReport_withRetry_yieldsOneFailureWithTitleFileAndFirstError', () => {
    const failures = parsePlaywrightLog(LIST_REPORT);

    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({ title: 'Login › works', file: 'tests/login.spec.ts', project: 'chromium', category: 'LOCATOR_NOT_FOUND' });
    expect(failures[0].message).not.toContain('second attempt');
  });

  it('sameFailure_fromLogAndFromResults_hasTheSameSignature', () => {
    const fromResults = collectFailures({ results: [failed('Login › works', MISSING_ELEMENT)], logs: null }).failures[0];

    expect(parsePlaywrightLog(LIST_REPORT)[0].signature).toBe(fromResults.signature);
  });
});

const failed = (title: string, error?: string) => ({ title, file: 'a.spec.ts', project: 'chromium', status: 'failed', durationMs: 10, error });
const passed = (title: string) => ({ title, file: 'a.spec.ts', project: 'chromium', status: 'passed', durationMs: 10 });

describe('analyseRun', () => {
  it('run_withPerTestErrors_readsThemInsteadOfCountingAssertions', () => {
    const { analysis } = analyseRun({ results: [failed('pays', REFUSED), passed('ok')], logs: null });

    expect(analysis).toMatchObject({ category: 'NETWORK', confidence: 'HIGH', source: 'RULE_BASED', model: null, failureCount: 1 });
    expect(analysis.failures[0]).toMatchObject({ title: 'pays', file: 'a.spec.ts', evidence: { source: 'TEST_ERROR' } });
    expect(analysis.failures[0].evidence?.excerpt).toContain('ERR_CONNECTION_REFUSED');
  });

  it('run_withoutAnyData_isUnknownAndSaysWhatIsMissing', () => {
    const { analysis } = analyseRun({ results: null, logs: null });

    expect(analysis).toMatchObject({ category: 'UNKNOWN', confidence: 'LOW', severityAssessment: 'UNKNOWN', failures: [] });
    expect(analysis.missing).toEqual(['No per-test results were stored for this run.', 'No console log was stored for this run.']);
  });

  it('run_withFailedTestsButNoMessages_namesTheGap', () => {
    const { analysis } = analyseRun({ results: [failed('a'), failed('b')], logs: null });

    expect(analysis.category).toBe('UNKNOWN');
    expect(analysis.missing).toContain('2 failed tests have no error message.');
  });

  it.each<[string, string, Category]>([
    ['dockerDown', '[runner] Docker is not available on the worker host. Start Docker and retry.', 'INFRASTRUCTURE'],
    ['lostRun', '[runner] Run lost: the worker stopped before it reported a result and the job is no longer in the queue. Start a new run.', 'INFRASTRUCTURE'],
    ['cloneFailed', '[runner] git clone failed (private repositories and redirects are not supported)', 'INFRASTRUCTURE'],
    ['wholeRunTimeout', '[runner] Run timed out and was stopped', 'TIMEOUT'],
    ['syntaxErrorInSpec', '[playwright] SyntaxError: /work/repo/a.spec.ts: Unexpected token (3:1)', 'SCRIPT_ERROR'],
  ])('run_failedAsAWhole_%s_usesTheRunnerMessage', (_name, line, category) => {
    const { analysis } = analyseRun({ results: [], logs: `npm noise 200 OK\n${line}\n` });

    expect(analysis).toMatchObject({ category, confidence: 'HIGH' });
    expect(analysis.failures[0].evidence).toEqual({ source: 'RUNNER', excerpt: line });
  });

  it('run_withMixedCauses_reportsTheMostFrequentWithLowerConfidence', () => {
    const results = [failed('1', REFUSED), failed('2', REFUSED), failed('3', WRONG_TEXT), failed('4', "TypeError: x"), failed('5', 'odd')];

    const { analysis } = analyseRun({ results, logs: null });

    expect(analysis).toMatchObject({ category: 'NETWORK', confidence: 'MEDIUM' });
    expect(analysis.hypothesis).toContain('2 of 5 failures');
    expect(analysis.categories.at(-1)).toEqual({ category: 'UNKNOWN', count: 1 });
  });

  it('run_withManyFailures_storesABoundedValidAnalysis', () => {
    const results = Array.from({ length: 300 }, (_, i) => failed(`t${i}`, `${ESC}[31m${'😀'.repeat(3000)}${ESC}[0m\u0000`));

    const { analysis } = analyseRun({ results, logs: null });
    const stored = JSON.stringify(analysis);

    expect(analysis.failures).toHaveLength(MAX_STORED_FAILURES);
    expect(stored.length).toBeLessThan(20_000);
    expect(stored).not.toMatch(/\\u0000|\\ud[89a-f]/i); // refused by Postgres JSON
    expect(analysisSchema.parse(JSON.parse(stored))).toEqual(analysis);
  });

  it('run_withMalformedResults_isAnalysedWithoutThem', () => {
    const { failures } = collectFailures({ results: [null, 'x', { title: 1 }, failed('ok', REFUSED)], logs: null });

    expect(failures.map((failure) => failure.title)).toEqual(['ok']);
  });
});

describe('analyseDefect', () => {
  const base = { stepsToReproduce: null, executionNotes: null };

  it('defect_withStatusCodeInText_isClassifiedFromIt', () => {
    const { analysis } = analyseDefect({ ...base, title: 'Payment Gateway Timeout', description: 'API returns 504 Gateway Timeout.' });

    expect(analysis).toMatchObject({ category: 'HTTP_SERVER_ERROR', confidence: 'MEDIUM' });
  });

  it('defect_withoutTechnicalDetail_isUnknown', () => {
    const { analysis } = analyseDefect({ ...base, title: 'Logo is ugly', description: 'Please change it' });

    expect(analysis).toMatchObject({ category: 'UNKNOWN', confidence: 'LOW' });
    expect(analysis.missing).toHaveLength(1);
  });
});

describe('maskSecrets', () => {
  it.each([
    ['bearerHeader', 'Authorization: Bearer test-fake-abcdef123456', 'test-fake-abcdef123456'],
    ['basicHeader', '"authorization": "Basic dGVzdDpmYWtl"', 'dGVzdDpmYWtl'],
    ['jwt', 'got eyJhbGciOiJI.eyJmYWtlIjoi.c2lnbmF0dXJl', 'c2lnbmF0dXJl'],
    ['jsonPasswordWithSpaces', '{"password":"fake pass word"}', 'pass word'],
    ['envAssignment', 'API_KEY=test-fake-key-1', 'test-fake-key-1'],
    ['urlCredentials', 'https://bob:fakepw@example.test/x', 'fakepw'],
    ['cookies', 'Set-Cookie: sid=fake1; other=fake2', 'fake2'],
    ['filledValue', '  - fill("fake-hunter2")', 'fake-hunter2'],
    ['apiToken', 'using plf_testfaketoken123', 'testfaketoken123'],
    ['privateKey', '-----BEGIN PRIVATE KEY-----\nZmFrZQ==\n-----END PRIVATE KEY-----', 'ZmFrZQ'],
  ])('maskSecrets_%s_removesTheValue', (_name, text, secret) => {
    expect(maskSecrets(text)).not.toContain(secret);
  });

  it('maskSecrets_ordinaryErrorText_isUnchanged', () => {
    for (const text of [MISSING_ELEMENT, WRONG_TEXT, REFUSED, 'Basic authentication is used']) expect(maskSecrets(text)).toBe(text);
  });
});

describe('text helpers', () => {
  it('cleanTerminalText_colouredOutput_becomesPlain', () => {
    expect(cleanTerminalText(`${ESC}[2mexpect(${ESC}[22m${ESC}[31mx${ESC}[39m)\r\nnext`)).toBe('expect(x)\nnext');
  });

  it('cut_insideAnEmoji_dropsTheHalf', () => {
    expect(cutEnd('a😀', 2)).toBe('a');
    expect(cutStart('😀a', 2)).toBe('a');
  });
});

describe('normaliseMessage', () => {
  it.each([
    ['timings', 'Timeout 5000ms exceeded', 'Timeout 30000ms exceeded'],
    ['uuids', 'no user 7b0d1f3e-1111-4222-8333-444455556666', 'no user 00000000-1111-4222-8333-444455556667'],
    ['receivedValues', 'Expected string: "x"\nReceived string: "Bob"', 'Expected string: "x"\nReceived string: "Alice"'],
    ['paths', 'Cannot open /work/repo/a/b.ts:12:5', 'Cannot open C:\\ci\\repo\\b.ts:9:1'],
    ['origins', 'at http://localhost:5173/login?x=1', 'at https://staging.example.test/login?x=2'],
  ])('normaliseMessage_%s_areIgnored', (_name, a, b) => {
    expect(normaliseMessage(a)).toBe(normaliseMessage(b));
  });

  it('normaliseMessage_differentLocators_stayDifferent', () => {
    expect(normaliseMessage(CLICK_TIMEOUT)).not.toBe(normaliseMessage(CLICK_TIMEOUT.replace('Pay', 'Cancel')));
  });
});

describe('adversarial input', () => {
  const unit = 60_000;
  it.each([
    ['spaces', ' '.repeat(unit)],
    ['openQuotes', 'token="'.repeat(unit / 7)],
    ['jwtPrefixes', 'eyJ'.repeat(unit / 3)],
    ['jwtPrefixesWithBreaks', '.eyJ-'.repeat(unit / 5)],
    ['slashes', '/a'.repeat(unit / 2)],
    ['keyHeaders', '-----BEGIN PRIVATE KEY-----'.repeat(unit / 27)],
    ['addresses', 'a.'.repeat(unit / 2)],
    ['urls', '://a:'.repeat(unit / 5)],
    ['failureHeaders', '1) › :1:1 › \n'.repeat(unit / 13)],
    ['escapeSequences', `${ESC}]${ESC}[`.repeat(unit / 4)],
    ['hexDigits', 'abcdef'.repeat(unit / 6)],
  ])('analysis_of%s_finishesQuickly', (_name, text) => {
    const start = performance.now();

    analyseRun({ results: [failed('t', text)], logs: text });
    maskForModel(text);

    // Linear work takes milliseconds; a backtracking pattern would need minutes at this size.
    expect(performance.now() - start).toBeLessThan(3_000);
  });
});

describe('clusterFailures', () => {
  let minute = 0;
  const run = (status: string, results: unknown[], over: Partial<RunRow> = {}): RunRow => {
    minute++;
    return {
      id: `e${minute}`,
      runId: `RUN-${minute}`,
      status,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, minute)),
      environmentId: null,
      automationProject: { id: 'ap', name: 'Suite' },
      results,
      logs: null,
      rootCauseHypothesis: null,
      ...over,
    };
  };
  const cluster = (...runs: RunRow[]) => clusterFailures(runs.map(digestRun));

  it('sameError_inEveryRun_isOneConsistentCluster', () => {
    const [first, second] = [run('FAILED', [failed('a', REFUSED), failed('b', REFUSED)]), run('FAILED', [failed('a', REFUSED)])];

    const clusters = cluster(first, second);

    expect(clusters).toHaveLength(1);
    expect(clusters[0]).toMatchObject({ occurrences: 3, runCount: 2, testCount: 2, behaviour: 'CONSISTENT', passedSince: 0 });
    expect(clusters[0].firstSeen).toBe(first.createdAt.toISOString());
    expect(clusters[0].lastSeen).toBe(second.createdAt.toISOString());
    expect(clusters[0].runs[0].executionId).toBe(second.id);
  });

  it('testThatPassedInBetween_isFlaky', () => {
    const clusters = cluster(run('FAILED', [failed('a', REFUSED)]), run('PASSED', [passed('a')]), run('FAILED', [failed('a', REFUSED)]));

    expect(clusters[0].behaviour).toBe('FLAKY');
  });

  it('passOnAnotherEnvironment_isNotFlaky', () => {
    const clusters = cluster(
      run('FAILED', [failed('a', REFUSED)], { environmentId: 'staging' }),
      run('PASSED', [passed('a')], { environmentId: 'production' }),
      run('FAILED', [failed('a', REFUSED)], { environmentId: 'staging' }),
    );

    expect(clusters[0].behaviour).toBe('CONSISTENT');
  });

  it('singleOccurrence_hasNoBehaviourButCountsLaterPasses', () => {
    const clusters = cluster(run('FAILED', [failed('a', REFUSED)]), run('PASSED', [passed('a')]), run('PASSED', [passed('a')]));

    expect(clusters[0]).toMatchObject({ behaviour: null, passedSince: 2 });
  });

  it('failuresWithoutMessage_areNotMergedAcrossTests', () => {
    expect(cluster(run('FAILED', [failed('a'), failed('b')]))).toHaveLength(2);
  });

  it('runsThatFailedAsAWhole_areClusteredByTheRunnerMessage', () => {
    const logs = (code: number) => `[runner] Cloning x${code}\n[runner] docker create failed: exit ${code}`;

    const clusters = cluster(run('FAILED', [], { logs: logs(1) }), run('FAILED', [], { logs: logs(2) }));

    expect(clusters).toHaveLength(1);
    expect(clusters[0]).toMatchObject({ category: 'INFRASTRUCTURE', runCount: 2, testCount: 0, behaviour: 'CONSISTENT' });
  });
});

describe('compareRuns', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute));
  const comparable = (over: Partial<ComparableRun>): ComparableRun => ({
    id: 'e', runId: 'RUN-002', createdAt: at(10), startTime: at(10), endTime: at(13), environmentId: 'e1', projectEnvironment: { name: 'Staging' }, results: [], ...over,
  });

  it('failedRun_nextToLastPass_showsWhatChanged', () => {
    const current = comparable({ results: [failed('a', 'x'), failed('new', 'x')] });
    const baseline = comparable({
      id: 'b', runId: 'RUN-001', createdAt: at(0), startTime: at(0), endTime: at(2), environmentId: 'e2', projectEnvironment: { name: 'UAT' }, results: [passed('a'), passed('gone')],
    });

    const result = compareRuns(current, baseline);

    expect(result.newFailures.map((test) => [test.title, test.previousStatus])).toEqual([['a', 'passed'], ['new', null]]);
    expect(result).toMatchObject({
      baseline: { runId: 'RUN-001' },
      notRunCount: 1,
      duration: { currentMs: 180_000, baselineMs: 120_000, changePercent: 50 },
      environment: { changed: true, current: 'Staging', baseline: 'UAT' },
    });
  });

  it('noPassingRunBefore_claimsNothing', () => {
    expect(compareRuns(comparable({ results: [failed('a', 'x')] }), null)).toMatchObject({ baseline: null, newFailures: [], notRunCount: null });
  });
});

describe('refineWithAi', () => {
  const draft = () => analyseRun({ results: [failed('pays', `${REFUSED}\npassword=test-fake-pw bob@example.com`)], logs: null });
  const answer = (category: Category) => ({ category, hypothesis: 'h', likelyCulprit: 'c', suggestedRemediation: 's' });
  const model = (category: Category) => vi.fn().mockResolvedValue({ data: answer(category), model: 'test-model' });

  it('sameCategory_keepsConfidenceAndEvidenceAndIsLabelled', async () => {
    const before = draft();

    const { analysis, warning } = await refineWithAi(before, 'Run', '', model('NETWORK'));

    expect(analysis).toMatchObject({ source: 'AI', model: 'test-model', hypothesis: 'h', confidence: 'HIGH' });
    expect(analysis.failures).toEqual(before.analysis.failures);
    expect(warning).toBeNull();
  });

  it('otherCategory_hasLowConfidence', async () => {
    const { analysis } = await refineWithAi(draft(), 'Run', '', model('TIMEOUT'));

    expect(analysis).toMatchObject({ category: 'TIMEOUT', confidence: 'LOW' });
  });

  it('noAnswer_returnsTheRuleBasedResultWithAWarning', async () => {
    const before = draft();

    const { analysis, warning } = await refineWithAi(before, 'Run', '', vi.fn().mockResolvedValue(null));

    expect(analysis).toBe(before.analysis);
    expect(warning).toMatch(/rule-based/);
  });

  it('nothingToAnalyse_doesNotCallTheModel', async () => {
    const complete = model('NETWORK');

    const { warning } = await refineWithAi(analyseRun({ results: null, logs: null }), 'Run', '', complete);

    expect(complete).not.toHaveBeenCalled();
    expect(warning).toMatch(/no error text/);
  });

  it('modelInput_isMaskedAndBounded', async () => {
    const complete = model('NETWORK');
    const log = `${'x'.repeat(50_000)}\nAPI_TOKEN=test-fake-token-9`;

    await refineWithAi(draft(), 'Run of bob@example.com', log, complete);
    const { prompt } = complete.mock.calls[0][0] as { prompt: string };

    expect(prompt).toMatch(/<untrusted-data-/);
    expect(prompt).not.toMatch(/test-fake-pw|test-fake-token-9|bob@example/);
    expect(JSON.stringify(buildModelInput(draft(), 'Run', log)).length).toBeLessThan(15_000);
  });
});
