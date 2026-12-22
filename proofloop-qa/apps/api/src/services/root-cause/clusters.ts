import { collectFailures, parseResults } from './run-failures';
import type { Category, Confidence, Failure } from './types';

const MAX_LISTED_RUNS = 10;
const MAX_LISTED_TESTS = 10;

export interface RunRow {
  id: string;
  runId: string;
  status: string;
  createdAt: Date;
  environmentId: string | null;
  automationProject: { id: string; name: string };
  results: unknown;
  logs: string | null;
  rootCauseHypothesis: string | null;
}

interface RunFailureDigest extends Pick<Failure, 'title' | 'file' | 'category' | 'confidence' | 'signature'> {
  /** Identity of the test across runs; for a run that failed as a whole, the run configuration. */
  key: string;
  excerpt: string | null;
  normalised: string;
}

/** What clustering needs of one run. Results and logs can be released afterwards. */
export interface RunDigest {
  executionId: string;
  runId: string;
  automationProjectId: string;
  automationProjectName: string;
  createdAt: Date;
  hasAnalysis: boolean;
  /** Keys of what passed in this run. */
  passed: Set<string>;
  failures: RunFailureDigest[];
}

export function digestRun(run: RunRow): RunDigest {
  // The environment belongs to the key: failing on staging and passing on production is not flaky.
  const scope = `${run.automationProject.id}|${run.environmentId ?? ''}`;
  const keyOf = (test: { title: string | null; file: string | null; project: string }) =>
    test.title === null ? scope : `${scope}|${test.project}|${test.file ?? ''}|${test.title}`;
  const passed = new Set(
    parseResults(run.results)
      .filter((result) => result.status === 'passed' || result.status === 'flaky')
      .map(keyOf),
  );
  if (run.status === 'PASSED') passed.add(scope);
  const { failures } = run.status === 'FAILED' ? collectFailures(run) : { failures: [] };
  return {
    executionId: run.id,
    runId: run.runId,
    automationProjectId: run.automationProject.id,
    automationProjectName: run.automationProject.name,
    createdAt: run.createdAt,
    hasAnalysis: !!run.rootCauseHypothesis,
    passed,
    failures: failures.map((failure) => ({
      key: keyOf(failure),
      title: failure.title,
      file: failure.file,
      category: failure.category,
      confidence: failure.confidence,
      signature: failure.signature,
      excerpt: failure.evidence?.excerpt ?? null,
      normalised: failure.normalised,
    })),
  };
}

export interface FailureCluster {
  signature: string;
  category: Category;
  confidence: Confidence;
  /** Error text without variable parts, and one real example of it. */
  pattern: string;
  excerpt: string | null;
  /** Failed tests over all runs. */
  occurrences: number;
  runCount: number;
  testCount: number;
  firstSeen: string;
  lastSeen: string;
  /**
   * CONSISTENT: the tests never passed between the first and the last occurrence.
   * FLAKY: they also passed in between. null: seen in one run only, so nothing can be said.
   */
  behaviour: 'CONSISTENT' | 'FLAKY' | null;
  /** Later runs in which one of the tests passed: a hint that the problem is solved. */
  passedSince: number;
  /** Newest first, at most 10. */
  runs: Array<{ executionId: string; runId: string; automationProjectId: string; automationProjectName: string; createdAt: string; hasAnalysis: boolean }>;
  tests: Array<{ title: string; file: string | null }>;
}

interface Group {
  sample: RunFailureDigest;
  occurrences: number;
  keys: Set<string>;
  tests: Map<string, { title: string; file: string | null }>;
  /** Indexes into the chronological run list, ascending. */
  runIndexes: number[];
}

function groupBySignature(runs: readonly RunDigest[]): Group[] {
  const groups = new Map<string, Group>();
  runs.forEach((run, index) => {
    for (const failure of run.failures) {
      const group: Group = groups.get(failure.signature) ?? { sample: failure, occurrences: 0, keys: new Set(), tests: new Map(), runIndexes: [] };
      groups.set(failure.signature, group);
      group.sample = failure; // the newest one
      group.occurrences++;
      group.keys.add(failure.key);
      if (failure.title !== null) group.tests.set(`${failure.file}|${failure.title}`, { title: failure.title, file: failure.file });
      if (group.runIndexes.at(-1) !== index) group.runIndexes.push(index);
    }
  });
  return [...groups.values()];
}

function toCluster(group: Group, runs: readonly RunDigest[]): FailureCluster {
  const { sample, runIndexes, keys } = group;
  const first = runIndexes[0];
  const last = runIndexes[runIndexes.length - 1];
  const failedIn = new Set(runIndexes);
  const passedIn = (run: RunDigest) => [...keys].some((key) => run.passed.has(key));
  const passedBetween = runs.slice(first, last).some((run, offset) => !failedIn.has(first + offset) && passedIn(run));
  return {
    signature: sample.signature,
    category: sample.category,
    confidence: sample.confidence,
    pattern: sample.normalised,
    excerpt: sample.excerpt,
    occurrences: group.occurrences,
    runCount: runIndexes.length,
    testCount: group.tests.size,
    firstSeen: runs[first].createdAt.toISOString(),
    lastSeen: runs[last].createdAt.toISOString(),
    behaviour: runIndexes.length < 2 ? null : passedBetween ? 'FLAKY' : 'CONSISTENT',
    passedSince: runs.slice(last + 1).filter(passedIn).length,
    runs: runIndexes
      .slice(-MAX_LISTED_RUNS)
      .reverse()
      .map((index) => {
        const { executionId, runId, automationProjectId, automationProjectName, createdAt, hasAnalysis } = runs[index];
        return { executionId, runId, automationProjectId, automationProjectName, createdAt: createdAt.toISOString(), hasAnalysis };
      }),
    tests: [...group.tests.values()].slice(0, MAX_LISTED_TESTS),
  };
}

/** Groups equal failures. `runs` must be in chronological order. Most widespread cluster first. */
export function clusterFailures(runs: readonly RunDigest[]): FailureCluster[] {
  return groupBySignature(runs)
    .map((group) => toCluster(group, runs))
    .sort((a, b) => b.runCount - a.runCount || b.occurrences - a.occurrences || b.lastSeen.localeCompare(a.lastSeen));
}
