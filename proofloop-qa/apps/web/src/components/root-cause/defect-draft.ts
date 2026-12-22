import type { DefectInitialValues } from '@/components/defects/defect-form';
import type { FailureCluster } from '@/lib/api/root-cause';
import { CATEGORY_LABELS, count } from './labels';

const MAX_TITLE = 150;

const shorten = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);
const firstLine = (text: string) => text.split('\n')[0];

function behaviourText(cluster: FailureCluster): string {
  if (cluster.behaviour === 'FLAKY') return 'Flaky: the affected tests also passed in between.';
  if (cluster.behaviour === 'CONSISTENT') return 'Consistent: the affected tests did not pass in between.';
  return 'Seen in one run so far.';
}

/** Facts of a cluster as a bug report. The severity is left at the form's default: that is the reporter's decision. */
export function draftDefect(cluster: FailureCluster): DefectInitialValues {
  const [test] = cluster.tests;
  const subject = test?.title ?? firstLine(cluster.excerpt ?? cluster.pattern);
  const hidden = cluster.testCount - cluster.tests.length;
  const [newest] = cluster.runs;
  return {
    title: shorten(`${CATEGORY_LABELS[cluster.category]}: ${subject}`, MAX_TITLE),
    description: [
      `${count(cluster.occurrences, 'failure')} in ${count(cluster.runCount, 'run')}, first seen ${cluster.firstSeen}, last seen ${cluster.lastSeen}.`,
      behaviourText(cluster),
      ...(cluster.excerpt ? ['', 'Error:', cluster.excerpt] : []),
      ...(cluster.tests.length > 0
        ? ['', 'Affected tests:', ...cluster.tests.map(({ title, file }) => `- ${title}${file ? ` (${file})` : ''}`), ...(hidden > 0 ? [`- and ${hidden} more`] : [])]
        : []),
    ].join('\n'),
    stepsToReproduce: newest ? `Run the automation project "${newest.automationProjectName}" (last failed in ${newest.runId}).` : '',
  };
}
