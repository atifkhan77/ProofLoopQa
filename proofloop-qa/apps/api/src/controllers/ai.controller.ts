import { Response } from 'express';
import { prisma } from '../db';
import { AuthRequest } from '../middlewares/auth.middleware';
import { summarizeCoverage } from '../services/ai/coverage';
import { generateDrafts } from '../services/ai/draft-generation';
import { saveDrafts } from '../services/ai/save-drafts';
import { getLlmStatus } from '../services/llm-client';
import { analyzeRootCause } from '../services/llm.service';
import { findOwnProject } from '../utils/access';
import { handleError, isUniqueViolation } from '../utils/http-error';
import { generateTestCasesSchema, saveDraftsSchema } from '../validations/ai.validation';

/** Requirement in the caller's organization, or null (answered with 404). */
const findRequirement = (id: string, organizationId: string) =>
  prisma.requirement.findFirst({
    where: { id, project: { organizationId } },
    include: { acceptanceCriteria: { orderBy: { createdAt: 'asc' } }, testCases: { select: { title: true } } },
  });

export const generateTestCases = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { requirementId, autoSave } = generateTestCasesSchema.parse({
      ...req.body,
      requirementId: req.params.requirementId || req.body?.requirementId,
    });
    const requirement = await findRequirement(requirementId, req.user!.organizationId);
    if (!requirement) {
      res.status(404).json({ error: 'Requirement not found' });
      return;
    }

    const existing = await prisma.testCase.findMany({
      where: { projectId: requirement.projectId },
      select: { id: true, tcId: true, title: true, tags: true },
    });
    const generated = await generateDrafts(
      { ...pickText(requirement), acceptanceCriteria: requirement.acceptanceCriteria.map((criterion) => criterion.description) },
      existing,
      requirement.testCases.map((testCase) => testCase.title),
    );

    // Model output is only stored after a person reviewed it (saveTestCaseDrafts).
    const needsReview = autoSave && generated.source === 'AI';
    const savedTestCases = autoSave && !needsReview ? await saveDrafts(req.user!, requirement, generated.drafts, generated.source) : [];

    res.json({
      requirementId: requirement.id,
      reqId: requirement.reqId,
      title: requirement.title,
      ...generated,
      warning: needsReview ? 'AI drafts are not saved automatically. Review them in AI QA Brain first.' : generated.warning,
      savedTestCases,
    });
  } catch (error) {
    handleSaveError(error, res);
  }
};

const pickText = ({ reqId, title, description, priority }: { reqId: string; title: string; description: string; priority: string }) => ({
  reqId,
  title,
  description,
  priority,
});

function handleSaveError(error: unknown, res: Response): void {
  if (isUniqueViolation(error)) {
    res.status(409).json({ error: 'Other test cases were created at the same time. Nothing was saved, please try again.' });
    return;
  }
  handleError(error, res);
}

/** Stores the drafts a person selected (and possibly edited). */
export const saveTestCaseDrafts = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { source, drafts } = saveDraftsSchema.parse(req.body);
    const requirement = await findRequirement(req.params.requirementId, req.user!.organizationId);
    if (!requirement) {
      res.status(404).json({ error: 'Requirement not found' });
      return;
    }
    res.status(201).json(await saveDrafts(req.user!, requirement, drafts, source));
  } catch (error) {
    handleSaveError(error, res);
  }
};

export const getAiStatus = (_req: AuthRequest, res: Response): void => {
  res.json(getLlmStatus());
};

export const getCoverageSuggestions = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    const requirements = await prisma.requirement.findMany({
      where: { projectId: project.id },
      include: {
        acceptanceCriteria: { select: { description: true }, orderBy: { createdAt: 'asc' } },
        testCases: { select: { title: true, description: true, testType: true, tags: true } },
      },
    });
    res.json(
      summarizeCoverage(
        requirements.map((requirement) => ({
          ...requirement,
          acceptanceCriteria: requirement.acceptanceCriteria.map((criterion) => criterion.description),
        })),
      ),
    );
  } catch (error) {
    handleError(error, res);
  }
};

/** Same roles as the generate-test-cases routes. */
const canGenerate = (req: AuthRequest) => ['ADMIN', 'QA_LEAD', 'QA_ENGINEER'].includes(req.user!.role);

export const getRootCauseForDefect = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { defectId } = req.params;

    const defect = await prisma.defect.findFirst({
      where: {
        id: defectId,
        project: { organizationId: req.user!.organizationId },
      },
    });

    if (!defect) {
      res.status(404).json({ error: 'Defect not found' });
      return;
    }

    // If already generated and not forced, return cached
    if (defect.rootCauseHypothesis && req.query.refresh !== 'true') {
      res.json({
        defectId: defect.id,
        bugId: defect.bugId,
        hypothesis: defect.rootCauseHypothesis,
        cached: true,
      });
      return;
    }

    // Generating calls the LLM (cost) and overwrites the stored hypothesis: not for VIEWERs.
    if (!canGenerate(req)) {
      res.status(403).json({ error: 'Forbidden: Insufficient permissions to generate an analysis' });
      return;
    }

    const analysis = await analyzeRootCause({
      title: defect.title,
      errorMessage: `${defect.title}\n${defect.description}`,
      stackTrace: defect.stepsToReproduce || '',
    });

    const updated = await prisma.defect.update({
      where: { id: defect.id },
      data: { rootCauseHypothesis: analysis.hypothesis },
    });

    res.json({
      defectId: defect.id,
      bugId: defect.bugId,
      analysis,
      hypothesis: updated.rootCauseHypothesis,
    });
  } catch (error) {
    handleError(error, res);
  }
};

export const getRootCauseForExecution = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { executionId } = req.params;

    const execution = await prisma.automationExecution.findFirst({
      where: {
        id: executionId,
        automationProject: { project: { organizationId: req.user!.organizationId } },
      },
      include: { automationProject: { include: { project: true } } },
    });

    if (!execution) {
      res.status(404).json({ error: 'Execution not found' });
      return;
    }

    if (!canGenerate(req)) {
      if (execution.rootCauseHypothesis) {
        res.json({ executionId: execution.id, runId: execution.runId, hypothesis: execution.rootCauseHypothesis, cached: true });
        return;
      }
      res.status(403).json({ error: 'Forbidden: Insufficient permissions to generate an analysis' });
      return;
    }

    const analysis = await analyzeRootCause({
      title: `Automation Execution ${execution.runId} (${execution.status})`,
      errorMessage: `Execution failed with ${execution.failedCount} failed assertion(s).`,
      stackTrace: execution.logUrl || '',
    });

    const updated = await prisma.automationExecution.update({
      where: { id: execution.id },
      data: { rootCauseHypothesis: analysis.hypothesis },
    });

    res.json({
      executionId: execution.id,
      runId: execution.runId,
      analysis,
      hypothesis: updated.rootCauseHypothesis,
    });
  } catch (error) {
    handleError(error, res);
  }
};
