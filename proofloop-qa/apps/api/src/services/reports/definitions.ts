/** The one place where report metrics are defined. The API returns these texts and the UI and CSV show them. */
export const DEFINITIONS = {
  passRate: {
    name: 'Overall pass rate',
    text: 'Test cases whose latest manual result in the period is passed, divided by all test cases with a result (passed, failed, blocked or skipped) in the period, rounded down. The release quality gate applies the same rule to all results ever recorded, so both agree when the period contains every result. Automated tests and API requests are not included.',
  },
  manualResults: {
    name: 'Manual results recorded',
    text: 'Every result recorded in a test cycle in the period, on the day it was recorded. A test case counts once per test cycle, so it can appear several times. This differs from the overall pass rate, which uses only the latest result of each test case.',
  },
  automatedTests: {
    name: 'Automated tests',
    text: 'Tests executed by finished automation runs, on the day the run ended. One run contributes every test it executed. Cancelled runs are left out. A run that failed before executing a test counts as a failed run without tests.',
  },
  apiCollection: {
    name: 'API collection runs',
    text: 'Requests executed as part of a collection run, on the day they were sent. One request is one result.',
  },
  apiAdhoc: {
    name: 'Single API requests',
    text: 'Requests sent one at a time from the API workspace. They are often exploratory, so read their results with care.',
  },
  coverage: {
    name: 'Requirement coverage',
    text: 'Requirements with at least one linked test case and no active critical defect on any of them, divided by all requirements, rounded down. This is the figure of the release quality gate. It is the current state, whatever the period.',
  },
  linked: {
    name: 'Linked to a test case',
    text: 'Requirements with at least one linked test case, with or without defects, divided by all requirements. This is the current state, whatever the period.',
  },
  executed: {
    name: 'Executed',
    text: 'Requirements with at least one linked test case whose latest manual result in the period is passed or failed, divided by all requirements. Blocked and skipped do not count, because nothing was tested.',
  },
  passing: {
    name: 'Passing',
    text: 'Executed requirements for which every executed test case passed, divided by all requirements.',
  },
  activeDefects: {
    name: 'Defects not closed',
    text: 'All defects that are not closed at the time the report is generated, whatever the period.',
  },
  defectsOpened: { name: 'Defects opened', text: 'Defects reported in the period.' },
  defectsClosed: {
    name: 'Defects closed',
    text: 'Defects closed in the period and not reopened since. Defects closed before closing dates were recorded are left out.',
  },
  density: {
    name: 'Defect density',
    text: 'Active defects of a module divided by its number of requirements. A defect belongs to the module of the requirement its test case is linked to; without such a link it is listed as unassigned. There is no density without requirements.',
  },
  ageing: {
    name: 'Defect age',
    text: 'Whole days from reporting an active defect until the report is generated.',
  },
  automationRate: {
    name: 'Automated test cases',
    text: 'Test cases marked as automated, divided by all test cases. Test cases in progress are not counted as automated. This is the current state, whatever the period.',
  },
  riskExposure: {
    name: 'Exposure of a requirement',
    text: 'Sum of (current score squared, divided by 25) over the risks of a requirement that are not closed. Squaring keeps many small risks from outranking one severe risk. This is the current state, whatever the period.',
  },
  riskScore: {
    name: 'Inherent and current risk score',
    text: 'The inherent score is probability times impact (1 to 25). The current score is the residual one once a risk is mitigated or accepted, otherwise the inherent one. Totals add up the risks that are not closed.',
  },
} as const satisfies Record<string, { name: string; text: string }>;

export type MetricKey = keyof typeof DEFINITIONS;
