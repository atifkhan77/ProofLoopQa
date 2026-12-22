import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Response } from 'express';
import type { Project } from '@proofloop/prisma';
import { AuthRequest } from '../middlewares/auth.middleware';
import {
  commentSchema,
  createDefectSchema,
  exportDefectsQuerySchema,
  listDefectsQuerySchema,
  pageQuerySchema,
  similarDefectsSchema,
  trendsQuerySchema,
  updateDefectSchema,
} from '../validations/defect.validation';
import { prisma } from '../db';
import { findOwnProject } from '../utils/access';
import { sendSlackCriticalDefectAlert, createJiraIssueForDefect } from '../services/integration.service';
import * as comments from '../services/defects/comments.service';
import * as defects from '../services/defects/defect.service';
import { notFound, sendDefectError } from '../services/defects/defect-error';
import { findDefects, personSelect } from '../services/defects/defect-query';
import { defectCsv } from '../services/defects/export';
import { getDefectHistory } from '../services/defects/history';

type Handler = (req: AuthRequest, res: Response) => Promise<void>;

/** Maps every failure to its response, so that the handlers below hold only the success path. */
const handler = (run: Handler): Handler => async (req, res) => {
  try {
    await run(req, res);
  } catch (error) {
    // An export that fails half-way cannot change its status: abort, so the client sees a failed
    // download instead of a file that is silently incomplete.
    if (res.headersSent) {
      console.error('[defect.controller] response aborted:', error);
      res.destroy();
      return;
    }
    sendDefectError(error, res);
  }
};

async function requireProject(req: AuthRequest): Promise<Project> {
  const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
  if (!project) throw notFound('Project');
  return project;
}

const sendPage = (res: Response, page: { total: number; items: unknown[] }) => {
  res.setHeader('X-Total-Count', String(page.total));
  res.json(page.items);
};

type CreatedDefect = Awaited<ReturnType<typeof defects.createDefect>>;

/** Fire and forget: an unreachable Slack or Jira must not fail or delay the bug report. */
function notifyIntegrations(project: Project, defect: CreatedDefect): void {
  if (defect.severity === 'CRITICAL') {
    sendSlackCriticalDefectAlert(project.id, {
      bugId: defect.bugId,
      title: defect.title,
      reporterName: `${defect.reporter.firstName} ${defect.reporter.lastName}`,
      projectName: project.name,
    }).catch((err) => console.error('[defect.controller] Slack critical defect alert error:', err));
  }

  createJiraIssueForDefect(project.id, {
    id: defect.id,
    bugId: defect.bugId,
    title: defect.title,
    description: defect.description,
    stepsToReproduce: defect.stepsToReproduce,
    severity: defect.severity,
  }).catch((err) => console.error('[defect.controller] Jira sync error:', err));
}

export const createDefect = handler(async (req, res) => {
  const data = createDefectSchema.parse(req.body);
  const project = await requireProject(req);
  const defect = await defects.createDefect(req.user!, project.id, data);
  notifyIntegrations(project, defect);
  res.status(201).json(defects.withTransitions(defect));
});

export const getProjectDefects = handler(async (req, res) => {
  const project = await requireProject(req);
  const query = listDefectsQuerySchema.parse(req.query);
  const { total, defects: items } = await findDefects(project.id, query);
  sendPage(res, { total, items: items.map(defects.withTransitions) });
});

async function* resume(first: string, rest: AsyncGenerator<string>) {
  yield first;
  yield* rest;
}

export const exportDefects = handler(async (req, res) => {
  const project = await requireProject(req);
  const csv = defectCsv(project.id, exportDefectsQuerySchema.parse(req.query));
  const first = await csv.next(); // a failing query still answers with a proper error status
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="defects.csv"');
  await pipeline(Readable.from(resume(first.value ?? '', csv)), res);
});

export const getDefectTrends = handler(async (req, res) => {
  const project = await requireProject(req);
  const { weeks } = trendsQuerySchema.parse(req.query);
  res.json(await defects.getDefectTrends(project.id, weeks));
});

export const getSimilarDefects = handler(async (req, res) => {
  const project = await requireProject(req);
  res.json(await defects.findSimilarDefects(project.id, similarDefectsSchema.parse(req.body)));
});

export const getDefectById = handler(async (req, res) => {
  const defect = await prisma.defect.findFirst({
    where: { id: req.params.defectId, project: { organizationId: req.user!.organizationId } },
    include: {
      testCase: { select: { id: true, tcId: true, title: true } },
      assignee: personSelect,
      reporter: personSelect,
    },
  });
  if (!defect) throw notFound('Defect');
  res.json(defects.withTransitions(defect));
});

export const updateDefect = handler(async (req, res) => {
  const data = updateDefectSchema.parse(req.body);
  res.json(defects.withTransitions(await defects.updateDefect(req.user!, req.params.defectId, data)));
});

export const deleteDefect = handler(async (req, res) => {
  await defects.deleteDefect(req.user!, req.params.defectId);
  res.status(204).end();
});

export const getHistory = handler(async (req, res) => {
  const { organizationId } = req.user!;
  const page = pageQuerySchema.parse(req.query);
  const defect = await defects.requireDefect(req.params.defectId, organizationId);
  sendPage(res, await getDefectHistory(defect.id, organizationId, page));
});

export const getComments = handler(async (req, res) => {
  sendPage(res, await comments.listComments(req.user!, req.params.defectId, pageQuerySchema.parse(req.query)));
});

export const createComment = handler(async (req, res) => {
  const { body } = commentSchema.parse(req.body);
  res.status(201).json(await comments.addComment(req.user!, req.params.defectId, body));
});

export const updateComment = handler(async (req, res) => {
  const { body } = commentSchema.parse(req.body);
  res.json(await comments.editComment(req.user!, req.params.defectId, req.params.commentId, body));
});

export const deleteComment = handler(async (req, res) => {
  await comments.deleteComment(req.user!, req.params.defectId, req.params.commentId);
  res.status(204).end();
});
