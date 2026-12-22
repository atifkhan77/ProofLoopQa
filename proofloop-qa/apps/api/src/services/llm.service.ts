import { UNTRUSTED_NOTICE, wrapUntrusted } from './ai/untrusted';
import { completeText, isLlmConfigured } from './llm-client';

export interface RootCauseAnalysisResult {
  hypothesis: string;
  likelyCulprit: string;
  severityAssessment: string;
  suggestedRemediation: string;
}

// ---------- Playwright script generation ----------

export interface ScriptSourceTestCase {
  tcId: string;
  title: string;
  description: string | null;
  preconditions: string | null;
  testData: string | null;
  testType: string;
  steps: Array<{ stepNumber: number; action: string; expectedResult: string }>;
}

export interface GeneratedScriptResult {
  code: string;
  source: 'AI' | 'TEMPLATE';
  model: string | null;
  /** Set when an LLM was configured but its output was unusable, so the template was used. */
  warning?: string;
}

const MAX_SCRIPT_LENGTH = 100_000;

/** Lowercase file-system-safe slug, e.g. "TC-001 Login works!" -> "tc-001-login-works". */
export function slugify(value: string, maxLength = 60): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
  return slug || 'test';
}

export function scriptFileName(testCase: { tcId: string; title: string }): string {
  return `${slugify(`${testCase.tcId} ${testCase.title}`)}.spec.ts`;
}

/** Strips a surrounding ```ts fence (models often add one despite instructions). */
function stripCodeFence(content: string): string {
  const fenced = content.match(/```(?:typescript|ts|javascript|js)?\s*\n([\s\S]*?)```/);
  return (fenced ? fenced[1] : content).trim();
}

/** Minimal shape check: a usable spec imports Playwright Test and declares a test. */
function looksLikePlaywrightSpec(code: string): boolean {
  return code.includes('@playwright/test') && /\btest(\.\w+)?\(/.test(code) && code.length <= MAX_SCRIPT_LENGTH;
}

/** JS string literal for embedding user text in generated code (JSON escaping is valid TS). */
const lit = (value: string) => JSON.stringify(value);

/** Comment-safe single line (user text must not close a block comment or break the line). */
const commentText = (value: string) => value.replace(/\*\//g, '* /').replace(/[\r\n]+/g, ' ').trim();

/**
 * Deterministic fallback when no LLM is configured or its output is unusable. Every step becomes a
 * test.step with a TODO; the test is marked test.fixme so it reports SKIPPED, never a false PASS.
 */
function templateScript(tc: ScriptSourceTestCase): string {
  const steps = [...tc.steps].sort((a, b) => a.stepNumber - b.stepNumber);
  const lines: string[] = [
    "import { test, expect } from '@playwright/test';",
    '',
    `// ${commentText(`${tc.tcId}: ${tc.title}`)}`,
    '// Generated from a template (no LLM configured). Implement each step, then remove test.fixme.',
  ];
  if (tc.preconditions) lines.push(`// Preconditions: ${commentText(tc.preconditions)}`);
  if (tc.testData) lines.push(`// Test data: ${commentText(tc.testData)}`);
  lines.push('', `test.fixme(${lit(`${tc.tcId}: ${tc.title}`)}, async ({ page }) => {`, "  await page.goto('/');");
  if (steps.length === 0) {
    lines.push('', '  // TODO: this test case has no steps yet.', '  await expect(page).toHaveURL(/.*/);');
  }
  for (const step of steps) {
    lines.push(
      '',
      `  await test.step(${lit(`Step ${step.stepNumber}: ${step.action}`)}, async () => {`,
      `    // Expected: ${commentText(step.expectedResult)}`,
      '    // TODO: implement this step.',
      '  });',
    );
  }
  lines.push('});', '');
  return lines.join('\n');
}

const SCRIPT_TIMEOUT_MS = 90_000;

const SCRIPT_SYSTEM_PROMPT = `You are a senior QA automation engineer. Write ONE Playwright Test spec file in TypeScript for the given test case.
${UNTRUSTED_NOTICE}

Rules
- Start with: import { test, expect } from '@playwright/test'; and import nothing else.
- One test() named "<tcId>: <title>"; wrap each step in await test.step('Step N: ...', async () => { ... }).
- Use RELATIVE URLs only (page.goto('/...')); baseURL is configured by the runner. Never hard-code hosts.
- Prefer user-facing locators: getByRole, getByLabel, getByText, getByTestId. No fixed waits (no waitForTimeout).
- Assert every expected result with expect(). For API test cases use the request fixture.
- Read credentials or secrets from process.env (e.g. process.env.TEST_USER_EMAIL), never hard-code them.
- Where a selector is unknown, choose the most likely accessible one and add a short // TODO comment.
- Return ONLY the TypeScript code, no explanations, no markdown fences.`;

/**
 * Turns a test case into a Playwright Test spec (TypeScript). Uses the configured provider
 * (see llm-client.ts), else the template above.
 * The spec must use relative URLs: the worker sets baseURL from the run's environment.
 */
export async function generatePlaywrightScript(tc: ScriptSourceTestCase): Promise<GeneratedScriptResult> {
  const template = { code: templateScript(tc), source: 'TEMPLATE' as const, model: null };
  if (!isLlmConfigured()) return template;

  const { tcId, title, testType, description, preconditions, testData } = tc;
  const steps = [...tc.steps]
    .sort((a, b) => a.stepNumber - b.stepNumber)
    .map(({ stepNumber, action, expectedResult }) => ({ stepNumber, action, expectedResult }));
  const answer = await completeText({
    system: SCRIPT_SYSTEM_PROMPT,
    prompt: `Write the spec for this test case.\n${wrapUntrusted({ tcId, title, testType, description, preconditions, testData, steps })}`,
    timeoutMs: SCRIPT_TIMEOUT_MS,
  });
  if (!answer) return { ...template, warning: 'AI provider call failed; a template was generated instead.' };

  const code = stripCodeFence(answer.data);
  if (!looksLikePlaywrightSpec(code)) {
    return { ...template, warning: 'AI output was not a valid Playwright spec; a template was generated instead.' };
  }
  return { code: code.endsWith('\n') ? code : `${code}\n`, source: 'AI', model: answer.model };
}

/**
 * Generates an automated Root Cause Hypothesis from a failed execution or stack trace.
 */
export async function analyzeRootCause(errorDetails: {
  title?: string;
  errorMessage?: string;
  stackTrace?: string;
  httpStatus?: number;
  url?: string;
}): Promise<RootCauseAnalysisResult> {
  const msg = errorDetails.errorMessage || errorDetails.title || 'Unknown failure';
  const stack = errorDetails.stackTrace || '';
  const status = errorDetails.httpStatus;

  if (status === 404) {
    return {
      hypothesis: 'Resource not found at target destination or route unmapped.',
      likelyCulprit: 'API Routing / Resource Identification',
      severityAssessment: 'HIGH',
      suggestedRemediation: 'Verify URL parameter encoding and verify database record existence before executing request.',
    };
  }

  if (status === 401 || status === 403) {
    return {
      hypothesis: 'Authentication or RBAC permission barrier rejected execution.',
      likelyCulprit: 'Access Control / Token Expiry',
      severityAssessment: 'CRITICAL',
      suggestedRemediation: 'Check token validity, renew JWT header, and verify required role permissions.',
    };
  }

  if (status && status >= 500) {
    return {
      hypothesis: 'Unhandled server exception or downstream database connection drop.',
      likelyCulprit: 'Backend Service Fault',
      severityAssessment: 'CRITICAL',
      suggestedRemediation: 'Inspect backend error logs, verify database connection pooling, and add defensive error handling.',
    };
  }

  if (msg.toLowerCase().includes('timeout') || stack.toLowerCase().includes('timeout')) {
    return {
      hypothesis: 'Operation timed out waiting for DOM element or external HTTP socket response.',
      likelyCulprit: 'Network Latency / Slow DOM Rendering',
      severityAssessment: 'MEDIUM',
      suggestedRemediation: 'Increase explicit assertion timeout or check target server responsiveness.',
    };
  }

  return {
    hypothesis: `Failure occurred during execution: "${msg}". Analysis indicates potential assertion or schema mismatch.`,
    likelyCulprit: 'Data Contract or Assertion Assertion Rule',
    severityAssessment: 'HIGH',
    suggestedRemediation: 'Inspect request payload schema and verify test preconditions match current environment data.',
  };
}
