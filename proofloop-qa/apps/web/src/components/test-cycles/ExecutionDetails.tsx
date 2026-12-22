import { Bug, FileText } from 'lucide-react';
import type { DefectInExecution, TestCaseInExecution, TestExecution } from '@/lib/api/test-cycles';
import { RESULT_DISPLAY } from './cycle-display';

function TextBlock({ title, text }: { title: string; text?: string | null }) {
  if (!text) return null;
  return (
    <div className="rounded-lg border border-border bg-sidebar-accent/20 p-3 text-xs">
      <h3 className="mb-1 font-semibold text-foreground">{title}</h3>
      <p className="whitespace-pre-wrap break-words text-sidebar-foreground">{text}</p>
    </div>
  );
}

function Steps({ steps = [] }: Pick<TestCaseInExecution, 'steps'>) {
  return (
    <div>
      <h3 className="mb-3 flex items-center text-sm font-bold text-foreground">
        <FileText className="mr-2 h-4 w-4" aria-hidden="true" /> Test Steps
      </h3>
      {steps.length === 0 ? (
        <p className="text-xs text-sidebar-foreground">No individual steps recorded for this test case.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-sidebar-accent/50 text-sidebar-foreground">
              <tr>
                <th scope="col" className="w-12 px-4 py-2.5 text-center">#</th>
                <th scope="col" className="px-4 py-2.5">Action / Step</th>
                <th scope="col" className="px-4 py-2.5">Expected Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {steps.map((step) => (
                <tr key={step.id}>
                  <td className="px-4 py-3 text-center font-bold text-sidebar-foreground">{step.stepNumber}</td>
                  <td className="px-4 py-3 font-medium text-foreground">{step.action}</td>
                  <td className="px-4 py-3 text-sidebar-foreground">{step.expectedResult}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function LinkedDefects({ defects }: { defects: DefectInExecution[] }) {
  if (defects.length === 0) return null;
  return (
    <div className="space-y-2 rounded-lg border border-border p-4">
      <h3 className="flex items-center text-xs font-bold text-foreground">
        <Bug className="mr-1.5 h-4 w-4 text-red-600 dark:text-red-500" aria-hidden="true" /> Linked Defects ({defects.length})
      </h3>
      <ul className="space-y-2">
        {defects.map((defect) => (
          <li key={defect.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border p-2 text-xs">
            <span className="min-w-0 break-words text-foreground">
              <span className="font-mono font-bold">{defect.bugId}</span> {defect.title}
            </span>
            <span className="text-sidebar-foreground">
              {defect.jiraTicketId && `Jira: ${defect.jiraTicketId} · `}
              {defect.severity} · {defect.status.replace('_', ' ')}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What to test and what is known about it: read-only part of the runner. */
export default function ExecutionDetails({ execution }: { execution: TestExecution }) {
  const { testCase, status, defects = [] } = execution;
  const { Icon, icon, label } = RESULT_DISPLAY[status];
  return (
    <>
      <div className="border-b border-border pb-4">
        <p className="mb-1.5 flex flex-wrap items-center gap-2 text-xs text-sidebar-foreground">
          <span className="font-mono text-sm font-bold text-foreground">{testCase.tcId}</span>
          <span>{testCase.testType}</span>
          <span>{testCase.priority} priority</span>
          <span className="inline-flex items-center gap-1 font-semibold text-foreground">
            <Icon className={`h-3.5 w-3.5 ${icon}`} aria-hidden="true" /> {label}
          </span>
        </p>
        <h2 className="break-words text-xl font-bold text-foreground">{testCase.title}</h2>
        {testCase.description && <p className="mt-1.5 text-sm text-sidebar-foreground">{testCase.description}</p>}
      </div>
      <div className="grid grid-cols-1 gap-4 empty:hidden md:grid-cols-2">
        <TextBlock title="Preconditions" text={testCase.preconditions} />
        <TextBlock title="Test Data" text={testCase.testData} />
      </div>
      <Steps steps={testCase.steps} />
      <LinkedDefects defects={defects} />
    </>
  );
}
