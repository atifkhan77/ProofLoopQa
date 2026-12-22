import { Response } from 'express';
import { AuthRequest } from '../middlewares/auth.middleware';
import { getCoverageGaps, getMatrix, getTraceabilityCsv } from '../services/requirements/traceability.service';
import { findOwnProject } from '../utils/access';
import { handleError } from '../utils/http-error';

type ProjectResponder = (project: { id: string }, res: Response) => Promise<void>;

/** All traceability reads start from a project of the caller's organization. */
const forOwnProject = (respond: ProjectResponder) => async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    await respond(project, res);
  } catch (error) {
    handleError(error, res);
  }
};

export const getTraceabilityMatrix = forOwnProject(async (project, res) => {
  res.json(await getMatrix(project.id));
});

export const getTraceabilityGaps = forOwnProject(async (project, res) => {
  res.json(await getCoverageGaps(project.id));
});

export const exportTraceability = forOwnProject(async (project, res) => {
  const csv = await getTraceabilityCsv(project.id);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="traceability-matrix.csv"');
  // Byte order mark: without it Excel reads UTF-8 as the local code page.
  res.send(`\uFEFF${csv}`);
});
