import { boundaryValues, findNumericLimits, fullText, mentionsSecurity, mentionsState, statementsOf, type NumericLimit } from './text-analysis';
import { PRIORITIES, type DraftContent, type Priority, type RequirementText, type TestType } from './types';

const MAX_STATEMENTS = 6;
const MAX_LIMITS = 6;
const MAX_TITLE_LENGTH = 180;
/** Statements are quoted in several fields; this keeps every field below the save limits. */
const MAX_QUOTE_LENGTH = 600;
/** The template cannot know what the text leaves open, so it says so instead of inventing a result. */
const UNSPECIFIED = 'If the requirement does not state the exact response, clarify it and record it here.';

const shorten = (text: string, length: number) => (text.length <= length ? text : `${text.slice(0, length - 1).trimEnd()}…`);
const title = (prefix: string, text: string) => shorten(`${prefix}: ${text}`, MAX_TITLE_LENGTH);

const priorityOf = (priority: string): Priority => PRIORITIES.find((value) => value === priority) ?? 'MEDIUM';

function testTypeOf(text: string): TestType {
  if (/\b(api|endpoint|http|webhook)\b/i.test(text)) return 'API';
  if (/\b(database|table|sql)\b/i.test(text)) return 'DATABASE';
  return 'FUNCTIONAL';
}

interface Context {
  reqId: string;
  priority: Priority;
}

const positiveCase = (statement: string, { reqId, priority }: Context): DraftContent => ({
  title: title('Valid case', statement),
  description: `One representative valid input for ${reqId}: ${statement}`,
  preconditions: '',
  technique: 'EQUIVALENCE_PARTITIONING',
  priority,
  testType: testTypeOf(statement),
  steps: [
    { action: `Prepare one typical valid situation for: "${statement}"`, expectedResult: 'All conditions named in the statement are met.' },
    { action: 'Perform the described action.', expectedResult: `The statement holds: "${statement}"` },
  ],
});

const negativeCase = (statement: string, { reqId, priority }: Context): DraftContent => ({
  title: title('Condition not met', statement),
  description: `The same action for ${reqId} while its condition is violated: ${statement}`,
  preconditions: '',
  technique: 'NEGATIVE',
  priority,
  testType: testTypeOf(statement),
  steps: [
    { action: `Break exactly one condition of: "${statement}"`, expectedResult: 'Every other condition is still met.' },
    { action: 'Perform the described action.', expectedResult: `The system does not report success and stored data is unchanged. ${UNSPECIFIED}` },
  ],
});

const boundaryCase = (statement: string, limit: NumericLimit, { reqId, priority }: Context): DraftContent => ({
  title: title(`Boundary "${limit.phrase}"`, statement),
  description: `Values below, on and above the limit "${limit.phrase}" stated in ${reqId}: ${statement}`,
  preconditions: '',
  technique: 'BOUNDARY',
  priority,
  testType: testTypeOf(statement),
  steps: boundaryValues(limit).map(({ value, isInside }) => ({
    action: `Repeat the described action with ${value}.`,
    expectedResult: isInside
      ? `${value} is inside "${limit.phrase}": it is handled as the requirement describes for values inside the limit.`
      : `${value} is outside "${limit.phrase}": it is not handled like a value inside the limit. ${UNSPECIFIED}`,
  })),
});

const stateCase = (statement: string, { reqId, priority }: Context): DraftContent => ({
  title: title('State change', statement),
  description: `State handling for ${reqId}: ${statement}`,
  preconditions: 'The item is in the state from which the statement starts.',
  technique: 'STATE',
  priority,
  testType: testTypeOf(statement),
  steps: [
    { action: `Trigger the state change described in: "${statement}"`, expectedResult: 'The new state is shown, and it is still there after a reload.' },
    { action: 'Trigger the same change a second time.', expectedResult: `The change is not applied twice. ${UNSPECIFIED}` },
  ],
});

const securityCase = (requirement: RequirementText, { reqId }: Context): DraftContent => ({
  title: title('Access without permission', requirement.title),
  description: `${reqId} mentions access, credentials or sensitive data, so callers without permission are tested.`,
  preconditions: 'One account that may use this feature and one that may not.',
  technique: 'SECURITY',
  priority: 'HIGH',
  testType: 'SECURITY',
  steps: [
    { action: `Attempt "${shorten(requirement.title, MAX_QUOTE_LENGTH)}" without signing in.`, expectedResult: 'Access is refused and no protected data is returned.' },
    { action: 'Attempt the same with the account that lacks permission.', expectedResult: 'Access is refused and nothing is changed.' },
  ],
});

/** Limits per statement; the description is included when the statements come from the acceptance criteria. */
function limitCases(requirement: RequirementText, statements: string[], context: Context): DraftContent[] {
  const extra = requirement.acceptanceCriteria.length > 0 ? statementsOf({ ...requirement, acceptanceCriteria: [] }) : [];
  const seen = new Set<string>();
  return [...statements, ...extra]
    .flatMap((statement) => findNumericLimits(statement).map((limit) => ({ statement, limit })))
    .filter(({ limit }) => {
      const key = [limit.min, limit.minInclusive, limit.max, limit.maxInclusive, limit.unit.toLowerCase()].join('|');
      return !seen.has(key) && Boolean(seen.add(key));
    })
    .slice(0, MAX_LIMITS)
    .map(({ statement, limit }) => boundaryCase(shorten(statement, MAX_QUOTE_LENGTH), limit, context));
}

/** Derives test cases from the requirement's own text by fixed rules. No model involved. */
export function generateFromTemplate(requirement: RequirementText): DraftContent[] {
  const context: Context = { reqId: requirement.reqId, priority: priorityOf(requirement.priority) };
  const allStatements = statementsOf(requirement);
  const statements = allStatements.slice(0, MAX_STATEMENTS).map((statement) => shorten(statement, MAX_QUOTE_LENGTH));
  const stateful = statements.find(mentionsState);
  return [
    ...statements.map((statement) => positiveCase(statement, context)),
    ...limitCases(requirement, allStatements, context),
    ...statements.map((statement) => negativeCase(statement, context)),
    ...(stateful ? [stateCase(stateful, context)] : []),
    ...(mentionsSecurity(fullText(requirement)) ? [securityCase(requirement, context)] : []),
  ];
}
