import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { AlertCircle, Bot, CheckCircle2, Loader2, Sparkles } from 'lucide-react';
import { CoveragePanel } from '@/components/ai/CoveragePanel';
import { DraftReview } from '@/components/ai/DraftReview';
import { ProviderStatus } from '@/components/ai/ProviderStatus';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useAuth } from '@/contexts/auth-context';
import {
  generateTestCases,
  getCoverageSuggestions,
  type CoverageSuggestions,
  type GenerateTestCasesResponse,
  type RequirementCoverage,
} from '@/lib/api/ai';
import { getProjects, type Project } from '@/lib/api/projects';
import type { TestCase } from '@/lib/api/test-cases';
import { getApiErrorMessage } from '@/lib/api-error';
import { canCreateTestCase } from '@/lib/permissions';

const selectClass =
  'mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50';

interface Generation {
  /** New per run, so that the review starts with fresh state. */
  key: string;
  result: GenerateTestCasesResponse;
}

interface SavedBatch {
  projectId: string;
  testCases: TestCase[];
}

export default function AiQaBrainPage() {
  const { projectId: routeProjectId } = useParams();
  const { user } = useAuth();
  const canGenerate = canCreateTestCase(user?.role);

  const [projects, setProjects] = useState<Project[] | null>(null);
  const [projectId, setProjectId] = useState(routeProjectId ?? '');
  const [requirementId, setRequirementId] = useState('');
  const [generation, setGeneration] = useState<Generation | null>(null);
  const [saved, setSaved] = useState<SavedBatch | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { coverage, isLoading, reload } = useCoverage(projectId, setError);

  useEffect(() => {
    getProjects()
      .then((list) => {
        setProjects(list);
        setProjectId((current) => current || (list[0]?.id ?? ''));
      })
      .catch((err: unknown) => {
        setProjects([]);
        setError(getApiErrorMessage(err, 'Failed to load projects'));
      });
  }, []);

  const requirements = [...(coverage?.requirements ?? [])].sort((a, b) => a.reqId.localeCompare(b.reqId, 'en', { numeric: true }));
  const requirement = requirements.find(({ id }) => id === requirementId) ?? requirements[0];

  const generate = async () => {
    if (!requirement) return;
    setIsGenerating(true);
    setError(null);
    setSaved(null);
    try {
      setGeneration({ key: crypto.randomUUID(), result: await generateTestCases(requirement.id) });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to generate test cases'));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSaved = (testCases: TestCase[]) => {
    setGeneration(null);
    setSaved({ projectId: testCases[0]?.projectId ?? projectId, testCases });
    reload();
  };

  const changeProject = (id: string) => {
    setProjectId(id);
    setRequirementId('');
    setError(null);
  };

  return (
    <div className="space-y-6">
      <header className="flex items-start gap-3 border-b border-border pb-5">
        <div className="rounded-lg bg-primary/10 p-2 text-primary">
          <Bot className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">AI QA Brain</h1>
          <p className="text-sm text-sidebar-foreground">Generate test case drafts from a requirement, review them, and save the ones you want.</p>
          <ProviderStatus />
        </div>
      </header>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-500">
          <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {saved && <SavedNotice {...saved} />}

      <section aria-labelledby="target-title" className="space-y-4 rounded-xl border border-border bg-sidebar p-4 shadow-sm sm:p-6">
        <h2 id="target-title" className="text-base font-semibold text-foreground">Target Specification Input</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="ai-project" className="block text-xs font-medium text-sidebar-foreground">Project</label>
            <select id="ai-project" className={selectClass} value={projectId} disabled={!projects?.length} onChange={(e) => changeProject(e.target.value)}>
              {projects?.length === 0 && <option value="">No projects found</option>}
              {projects?.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="ai-requirement" className="block text-xs font-medium text-sidebar-foreground">Requirement</label>
            <select id="ai-requirement" className={selectClass} value={requirement?.id ?? ''} disabled={!requirement} onChange={(e) => setRequirementId(e.target.value)}>
              {!requirement && <option value="">{isLoading ? 'Loading requirements…' : 'No requirements found for this project'}</option>}
              {requirements.map(({ id, reqId, title }) => <option key={id} value={id}>{reqId}: {title}</option>)}
            </select>
          </div>
        </div>
        {requirement && <RequirementPreview requirement={requirement} />}
        <div className="flex flex-wrap items-center justify-end gap-3">
          {!canGenerate && <p className="text-sm text-sidebar-foreground">Your role can view coverage but not generate test cases.</p>}
          <Button onClick={() => (generation ? setIsConfirming(true) : void generate())} disabled={!canGenerate || !requirement || isGenerating}>
            {isGenerating ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
            {isGenerating ? 'Generating drafts…' : 'Synthesize Test Cases'}
          </Button>
        </div>
      </section>

      {generation && <DraftReview key={generation.key} result={generation.result} onSaved={handleSaved} />}
      {coverage && <CoveragePanel coverage={coverage} onSelect={setRequirementId} />}
      <ConfirmDialog
        open={isConfirming}
        title="Replace the current drafts?"
        description="The drafts below are not saved. Generating again discards them and your edits."
        confirmLabel="Discard and generate"
        onConfirm={async () => void generate()}
        onClose={() => setIsConfirming(false)}
      />
    </div>
  );
}

/** Coverage of the selected project. Answers for a project that is no longer selected are dropped. */
function useCoverage(projectId: string, onError: (message: string) => void) {
  const [loaded, setLoaded] = useState<{ projectId: string; coverage: CoverageSuggestions | null } | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!projectId) return;
    let isCurrent = true;
    getCoverageSuggestions(projectId)
      .then((coverage) => isCurrent && setLoaded({ projectId, coverage }))
      .catch((err: unknown) => {
        if (!isCurrent) return;
        setLoaded({ projectId, coverage: null });
        onError(getApiErrorMessage(err, 'Failed to load requirements'));
      });
    return () => {
      isCurrent = false;
    };
  }, [projectId, version, onError]);

  const isLoaded = loaded?.projectId === projectId;
  return {
    coverage: isLoaded ? loaded.coverage : null,
    isLoading: projectId !== '' && !isLoaded,
    reload: useCallback(() => setVersion((current) => current + 1), []),
  };
}

function RequirementPreview({ requirement }: { requirement: RequirementCoverage }) {
  return (
    <div className="space-y-2 rounded-lg border border-border bg-background p-4 text-sm">
      <h3 className="break-words font-medium text-foreground">{requirement.title}</h3>
      <p className="whitespace-pre-wrap break-words text-sidebar-foreground">{requirement.description}</p>
      {requirement.acceptanceCriteria.length > 0 && (
        <ul aria-label="Acceptance criteria" className="list-disc space-y-1 pl-5 text-sidebar-foreground">
          {requirement.acceptanceCriteria.map((criterion, index) => <li key={index} className="break-words">{criterion}</li>)}
        </ul>
      )}
    </div>
  );
}

function SavedNotice({ projectId, testCases }: SavedBatch) {
  return (
    <div role="status" className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-foreground">
      <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-500" aria-hidden="true" />
      <span>
        Saved {testCases.length} test {testCases.length === 1 ? 'case' : 'cases'}: {testCases.map(({ tcId }) => tcId).join(', ')}.{' '}
        <Link to={`/projects/${projectId}/test-cases`} className="font-medium text-primary underline underline-offset-2">Open test cases</Link>
      </span>
    </div>
  );
}
