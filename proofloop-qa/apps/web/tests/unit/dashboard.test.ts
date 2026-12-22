import { describe, expect, it } from 'vitest';
import { describeAction, formatPercent } from '@/components/dashboard/format';
import { listDeletedContent } from '@/components/projects/deletion-summary';
import { activeNavPath, navigation } from '@/config/navigation';

describe('activeNavPath', () => {
  it.each([
    ['root_isDashboard', '/', '/'],
    ['projectOverview_isDashboard', '/projects/p1', '/'],
    ['projectSection_isItsModule', '/projects/p1/risks', '/risks'],
    ['qualityGateAlias_isReleases', '/projects/p1/quality-gate', '/releases'],
    ['traceability_isRequirements', '/projects/p1/traceability', '/requirements'],
    ['moduleRequirements_isRequirements', '/modules/m1/requirements', '/requirements'],
    ['detailPage_isItsList', '/test-cases/tc1', '/test-cases'],
    ['testCycle_isRegression', '/test-cycles/c1', '/regression'],
    ['unknownPage_isNone', '/nope', null],
  ])('activeNavPath_%s', (_name, pathname, expected) => {
    expect(activeNavPath(pathname)).toBe(expected);
  });

  it('activeNavPath_everySidebarEntry_marksItself', () => {
    expect(navigation.map((item) => activeNavPath(item.path))).toEqual(navigation.map((item) => item.path));
  });
});

describe('dashboard format', () => {
  it('formatPercent_withoutData_saysSo', () => {
    expect(formatPercent({ percent: null, part: 0, total: 0 })).toBe('No data');
    expect(formatPercent({ percent: 0, part: 0, total: 2 })).toBe('0%');
  });

  it.each([
    ['test_case.drafts_saved', 'Test case drafts saved'],
    ['defect.jira_linked', 'Defect Jira linked'],
    ['api_collection.created', 'API collection created'],
  ])('describeAction_%s_isReadable', (action, expected) => {
    expect(describeAction(action)).toBe(expected);
  });
});

describe('listDeletedContent', () => {
  const empty = {
    modules: 0, requirements: 0, risks: 0, testCases: 0, testCycles: 0, defects: 0,
    automationProjects: 0, automationRuns: 0, apiCollections: 0, environments: 0, gateEvaluations: 0,
  };

  it('listDeletedContent_emptyProject_isEmpty', () => {
    expect(listDeletedContent(empty)).toEqual([]);
  });

  it('listDeletedContent_mixedCounts_usesSingularAndPlural', () => {
    expect(listDeletedContent({ ...empty, modules: 1, testCases: 4 })).toEqual(['1 module', '4 test cases']);
  });
});
