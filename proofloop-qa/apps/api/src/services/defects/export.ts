import type { DefectFilters } from '../../validations/defect.validation';
import { csvRow } from './csv';
import { defectBatches } from './defect-query';

const HEADER = [
  'Bug ID', 'Title', 'Severity', 'Status', 'Reporter', 'Assignee', 'Test Case', 'Jira Ticket',
  'Created At', 'Updated At', 'Closed At', 'Description', 'Steps to Reproduce',
];

const fullName = (person: { firstName: string; lastName: string } | null) => person && `${person.firstName} ${person.lastName}`;

/** CSV text in chunks: byte order mark (Excel reads the file as UTF-8) + header, then the rows. */
export async function* defectCsv(projectId: string, filters: DefectFilters): AsyncGenerator<string> {
  let prefix = `\uFEFF${csvRow(HEADER)}`;
  for await (const batch of defectBatches(projectId, filters)) {
    const rows = batch.map((d) =>
      csvRow([
        d.bugId, d.title, d.severity, d.status, fullName(d.reporter), fullName(d.assignee), d.testCase?.tcId, d.jiraTicketId,
        d.createdAt, d.updatedAt, d.closedAt, d.description, d.stepsToReproduce,
      ]),
    );
    yield prefix + rows.join('');
    prefix = '';
  }
}
