import type { JsonReport } from '../sandbox/report';

/** One attachment of a test result, exactly as the untrusted report names it. */
export interface Candidate {
  name: string;
  testTitle: string;
  failed: boolean;
  path: string | null;
  /** Base64 content of attachments that were passed as a body instead of a file. */
  body: string | null;
}

type Suite = NonNullable<JsonReport['suites']>[number];
type Spec = NonNullable<Suite['specs']>[number];

/** The report comes from untrusted code: a field typed as a list can be anything. */
const list = <T>(value: T[] | undefined): T[] => (Array.isArray(value) ? value.filter((item) => typeof item === 'object' && item !== null) : []);
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function fromSpec(spec: Spec): Candidate[] {
  return list(spec.tests).flatMap((test) =>
    list(test.results)
      .flatMap((run) => list(run.attachments))
      .map((attachment) => ({
        name: text(attachment.name) || 'attachment',
        testTitle: text(spec.title) ?? '',
        failed: test.status === 'unexpected',
        path: text(attachment.path),
        body: text((attachment as { body?: unknown }).body),
      })),
  );
}

const fromSuite = (suite: Suite): Candidate[] => [...list(suite.specs).flatMap(fromSpec), ...list(suite.suites).flatMap(fromSuite)];

/** Attachments of failed tests first: when a limit is reached, they are the ones worth keeping. */
export function listCandidates(reports: JsonReport[]): Candidate[] {
  const all = reports.flatMap((report) => list(report.suites).flatMap(fromSuite));
  return [...all.filter((candidate) => candidate.failed), ...all.filter((candidate) => !candidate.failed)];
}
