import { Response } from 'express';
import { AuthRequest } from '../middlewares/auth.middleware';
import { sectionToCsv } from '../services/reports/csv';
import { buildReport, type ProjectReport } from '../services/reports/report.service';
import { findOwnProject } from '../utils/access';
import { handleError } from '../utils/http-error';
import { exportSectionSchema, parseReportQuery } from '../validations/report.validation';

/** The requested report, or null after answering 404. */
async function loadReport(req: AuthRequest, res: Response): Promise<ProjectReport | null> {
  const now = new Date();
  const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return null;
  }
  const result = await buildReport(project, parseReportQuery(req.query, now), now);
  if (result.ok) return result.report;
  res.status(404).json({ error: `${result.missing} not found` });
  return null;
}

export const getProjectReports = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const report = await loadReport(req, res);
    if (report) res.json(report);
  } catch (error) {
    handleError(error, res);
  }
};

/** One section as CSV, with the same filters as the report. */
export const exportProjectReport = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { section } = exportSectionSchema.parse(req.query);
    const report = await loadReport(req, res);
    if (!report) return;
    const { from, to } = report.period;
    res.setHeader('Content-Disposition', `attachment; filename="report-${section}-${from}-${to}.csv"`);
    res.type('text/csv').send(sectionToCsv(section, report));
  } catch (error) {
    handleError(error, res);
  }
};
