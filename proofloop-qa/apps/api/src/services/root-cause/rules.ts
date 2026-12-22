import type { Category, EvidenceSource } from './types';

export interface Rule {
  category: Category;
  /** specific: the text names the cause. generic: other causes produce the same text as well. */
  strength: 'specific' | 'generic';
  /** Tested per line (at most 500 characters), so evidence is always a line that really exists. */
  pattern: RegExp;
  /** Another line must match as well / must not match. */
  requires?: RegExp;
  unless?: RegExp;
  /** Default: every source. */
  sources?: readonly EvidenceSource[];
}

const specific = (category: Category, pattern: RegExp, more: Partial<Rule> = {}): Rule => ({ category, strength: 'specific', pattern, ...more });
const generic = (category: Category, pattern: RegExp, more: Partial<Rule> = {}): Rule => ({ category, strength: 'generic', pattern, ...more });

const RUNNER_ONLY = { sources: ['RUNNER'] } as const;
const TIMED_OUT = /Timeout \d{1,9}ms exceeded|Test timeout of \d{1,9}ms|Timed out \d{1,9}ms/;
const EXPECTED_SUCCESS = /^\s{0,10}Expected:\s{1,10}[23]\d\d$/;

/**
 * First match wins. The order goes from causes to symptoms: a refused connection also ends in a
 * timeout, and a failed login also ends in a missing element. Quantifiers are bounded and never nested.
 */
export const RULES: readonly Rule[] = [
  specific('OUT_OF_MEMORY', /JavaScript heap out of memory|OOMKilled|\bENOMEM\b|Cannot allocate memory/),

  specific('DEPENDENCY', /Executable doesn't exist at|npx playwright install/),
  specific('DEPENDENCY', /\bnpm (?:ERR!|error) |\bERESOLVE\b|\bERR_PNPM_/),
  specific('DEPENDENCY', /Cannot find (?:module|package) ['"]|ERR_MODULE_NOT_FOUND/),
  specific('DEPENDENCY', /Host system is missing dependencies|error while loading shared libraries/),

  specific('INFRASTRUCTURE', /Docker is not available|docker (?:create|cp) failed|Could not pull the image|Run lost: the worker stopped/, RUNNER_ONLY),
  specific('INFRASTRUCTURE', /git clone (?:failed|timed out)|Repository (?:URL|host) .{1,300}(?:must|not)\b|Invalid branch name/, RUNNER_ONLY),
  specific('INFRASTRUCTURE', /\bENOSPC\b|No space left on device/),
  specific('INFRASTRUCTURE', /Nothing to run:|No tests found|No test passed \(all skipped or none found\)/, { sources: ['RUNNER', 'LOG'] }),
  specific('TIMEOUT', /Run timed out and was stopped/, RUNNER_ONLY),
  generic('OUT_OF_MEMORY', /exited with code 137\b/, RUNNER_ONLY),

  specific('STRICT_MODE_VIOLATION', /strict mode violation/),

  specific('DNS_TLS', /ERR_NAME_NOT_RESOLVED|\bENOTFOUND\b|\bEAI_AGAIN\b|NS_ERROR_UNKNOWN_HOST|Could not resolve host/),
  specific('DNS_TLS', /ERR_CERT_|ERR_SSL_|CERT_HAS_EXPIRED|DEPTH_ZERO_SELF_SIGNED_CERT|self[- ]signed certificate|unable to verify the first certificate|SEC_ERROR_/i),
  specific('NETWORK', /ERR_CONNECTION_|ERR_INTERNET_DISCONNECTED|ERR_ADDRESS_UNREACHABLE|ERR_EMPTY_RESPONSE|ERR_TOO_MANY_REDIRECTS|ERR_NETWORK_CHANGED/),
  specific('NETWORK', /\bECONN(?:REFUSED|RESET|ABORTED)\b|\bEHOSTUNREACH\b|\bENETUNREACH\b|\bETIMEDOUT\b|NS_ERROR_CONNECTION_REFUSED/),
  generic('NETWORK', /socket hang up|TypeError: (?:fetch failed|Failed to fetch)|net::ERR_/),

  specific('BROWSER_CRASH', /\b(?:Page|Target) crashed\b|browserType\.launch: |Failed to launch the browser/i),

  specific('AUTHENTICATION', /\b401 Unauthori[sz]ed\b|\b403 Forbidden\b/i),
  specific('AUTHENTICATION', /(?:\bstatus(?: code)?|\bHTTP(?:\/\d(?:\.\d)?)?|←)\s{0,3}[:=]?\s{0,3}40[13]\b/i),
  generic('AUTHENTICATION', /^\s{0,10}Received:\s{1,10}40[13]$/, { requires: EXPECTED_SUCCESS }),
  generic('AUTHENTICATION', /\b(?:invalid credentials|jwt expired|token (?:has )?expired|session (?:has )?expired|access denied|permission denied)\b/i, {
    sources: ['TEST_ERROR', 'DEFECT'],
  }),
  specific('HTTP_SERVER_ERROR', /\b5\d\d (?:Internal Server Error|Not Implemented|Bad Gateway|Service Unavailable|Gateway Time-?out)\b/i),
  specific('HTTP_SERVER_ERROR', /(?:\bstatus(?: code)?|\bHTTP(?:\/\d(?:\.\d)?)?|←)\s{0,3}[:=]?\s{0,3}5\d\d\b/i),
  generic('HTTP_SERVER_ERROR', /^\s{0,10}Received:\s{1,10}5\d\d$/, { requires: EXPECTED_SUCCESS }),
  specific('HTTP_CLIENT_ERROR', /\b4\d\d (?:Bad Request|Not Found|Method Not Allowed|Conflict|Gone|Unprocessable (?:Entity|Content)|Too Many Requests)\b/i),
  specific('HTTP_CLIENT_ERROR', /(?:\bstatus(?: code)?|\bHTTP(?:\/\d(?:\.\d)?)?|←)\s{0,3}[:=]?\s{0,3}4\d\d\b/i),
  generic('HTTP_CLIENT_ERROR', /^\s{0,10}Received:\s{1,10}4\d\d$/, { requires: EXPECTED_SUCCESS }),

  specific('SCRIPT_ERROR', /^\s{0,10}(?:\[playwright\] )?(?:Error: )?(?:[\w.]{1,60}: )?(?:ReferenceError|SyntaxError|TypeError|RangeError): /),
  specific('SCRIPT_ERROR', /\berror TS\d{3,5}: /),

  specific('LOCATOR_NOT_FOUND', /element\(s\) not found/),
  specific('LOCATOR_NOT_FOUND', /waiting for (?:locator|getBy\w{1,20}|frameLocator)\(/, { requires: TIMED_OUT, unless: /locator resolved to/ }),

  generic('NETWORK', /(?:page\.(?:goto|reload|waitForURL|waitForNavigation)|frame\.goto): (?:Test timeout|Timeout|Navigation timeout)/),
  specific('ASSERTION_MISMATCH', /\bexpect\(.{0,200}\)\.|\bAssertionError\b/, { sources: ['TEST_ERROR'] }),
  generic('ASSERTION_MISMATCH', /\bexpect\((?:received|locator|page)\)\.|\bAssertionError\b/),
  specific('TIMEOUT', TIMED_OUT),
  generic('TIMEOUT', /\btim(?:ed|es|e)[ -]?outs?\b/i, { sources: ['TEST_ERROR', 'DEFECT'] }),
  generic('BROWSER_CRASH', /Target (?:page, context or browser has been closed|closed)|Browser (?:has been )?closed/),
];

export interface CategoryProfile {
  label: string;
  /** Full sentence that starts the hypothesis. */
  summary: string;
  culprit: string;
  /** Impact on the run, not on users: HIGH = nothing can be tested until it is fixed. */
  severity: 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN';
  remediation: string;
}

export const PROFILES: Record<Category, CategoryProfile> = {
  ASSERTION_MISMATCH: {
    label: 'Assertion mismatch',
    summary: 'The application answered, but with a different value than the test expects.',
    culprit: 'Application behaviour or outdated expectation',
    severity: 'MEDIUM',
    remediation: 'Compare the expected and received values below. If the new value is intended, update the test; otherwise report a defect.',
  },
  LOCATOR_NOT_FOUND: {
    label: 'Element not found',
    summary: 'An element the test waited for never appeared.',
    culprit: 'Changed page structure, or an earlier step that did not reach the expected page',
    severity: 'MEDIUM',
    remediation: 'Open the page at this step and check that the element exists under this locator. If the page itself is wrong, look at the previous step.',
  },
  STRICT_MODE_VIOLATION: {
    label: 'Ambiguous locator',
    summary: 'A locator matched more than one element, so Playwright refused to choose.',
    culprit: 'Test locator',
    severity: 'LOW',
    remediation: 'Make the locator unique, for example with an exact name, a parent region or a test id.',
  },
  TIMEOUT: {
    label: 'Timeout',
    summary: 'An operation did not finish within its time limit.',
    culprit: 'Slow application, slow environment, or an element that never became ready',
    severity: 'MEDIUM',
    remediation: 'Check what the test was waiting for and how long it takes by hand. Raise the limit only if the slowness is expected.',
  },
  NETWORK: {
    label: 'Navigation or network',
    summary: 'The connection to the application failed.',
    culprit: 'Target application not running or not reachable from the runner',
    severity: 'HIGH',
    remediation: 'Check that the environment is up, that its base URL and port are correct, and that the runner may reach it.',
  },
  DNS_TLS: {
    label: 'DNS or TLS',
    summary: 'The host name could not be resolved or its certificate was not accepted.',
    culprit: 'Host name, DNS or certificate of the environment',
    severity: 'HIGH',
    remediation: 'Check the spelling of the base URL, its DNS record, and the validity of its certificate.',
  },
  HTTP_CLIENT_ERROR: {
    label: 'HTTP 4xx',
    summary: 'The server refused the request as invalid (HTTP 4xx).',
    culprit: 'Request data, route or test data',
    severity: 'MEDIUM',
    remediation: 'Compare the request with the API contract and check that the records it refers to exist in this environment.',
  },
  HTTP_SERVER_ERROR: {
    label: 'HTTP 5xx',
    summary: 'The server failed while it handled a request (HTTP 5xx).',
    culprit: 'Backend service or one of its dependencies',
    severity: 'HIGH',
    remediation: 'Look up the request in the server log at the time of the failure and check the services it depends on.',
  },
  AUTHENTICATION: {
    label: 'Authentication or authorization',
    summary: 'A request or login was rejected for missing or insufficient permissions.',
    culprit: 'Credentials, expired session or role of the test user',
    severity: 'HIGH',
    remediation: 'Check the credentials in the environment variables, the state of the test user, and the role the action needs.',
  },
  SCRIPT_ERROR: {
    label: 'Test script error',
    summary: 'The code itself failed with a programming error.',
    culprit: 'Test script, or page code it evaluated',
    severity: 'MEDIUM',
    remediation: 'Fix the statement named in the error. Values that may be missing need a check before they are used.',
  },
  DEPENDENCY: {
    label: 'Dependency or installation',
    summary: 'A package or browser the tests need is not installed.',
    culprit: 'package.json, lockfile or browser installation',
    severity: 'HIGH',
    remediation: 'Install the missing package or browser, commit the lockfile, and check that versions match.',
  },
  BROWSER_CRASH: {
    label: 'Browser crash',
    summary: 'The browser could not start or stopped during the test.',
    culprit: 'Browser process or resources of the runner',
    severity: 'HIGH',
    remediation: 'Run the test again alone. If it crashes every time, check memory limits and the browser version.',
  },
  OUT_OF_MEMORY: {
    label: 'Out of memory',
    summary: 'A process ran out of memory and was stopped.',
    culprit: 'Memory limit of the runner, or a leak in the tests',
    severity: 'HIGH',
    remediation: 'Use fewer parallel workers or split the suite, and check for pages and contexts that are never closed.',
  },
  INFRASTRUCTURE: {
    label: 'Infrastructure or run setup',
    summary: 'The run could not be set up, so the application was not tested.',
    culprit: 'Runner, repository settings or test selection',
    severity: 'HIGH',
    remediation: 'Fix the setup problem named below and start a new run. This failure says nothing about the application.',
  },
  UNKNOWN: {
    label: 'Unknown',
    summary: 'The cause could not be determined from the stored data.',
    culprit: 'Not determined',
    severity: 'UNKNOWN',
    remediation: 'See the missing information below, or read the console log of the run.',
  },
};
