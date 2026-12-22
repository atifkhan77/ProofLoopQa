import { handler } from '../services/automation/http';
import * as projects from '../services/automation/project.service';
import * as runs from '../services/automation/run.service';
import {
  createAutomationProjectSchema,
  listRunsQuerySchema,
  triggerExecutionSchema,
  updateAutomationProjectSchema,
} from '../validations/automation.validation';

export const createAutomationProject = handler(async (req, res) => {
  const data = createAutomationProjectSchema.parse(req.body);
  res.status(201).json(await projects.createAutomationProject(req.user!, req.params.projectId, data));
});

export const getAutomationProjects = handler(async (req, res) => {
  res.json(await projects.listAutomationProjects(req.user!, req.params.projectId));
});

export const updateAutomationProject = handler(async (req, res) => {
  const data = updateAutomationProjectSchema.parse(req.body);
  res.json(await projects.updateAutomationProject(req.user!, req.params.automationProjectId, data));
});

export const deleteAutomationProject = handler(async (req, res) => {
  await projects.deleteAutomationProject(req.user!, req.params.automationProjectId);
  res.status(204).end();
});

export const triggerExecution = handler(async (req, res) => {
  const data = triggerExecutionSchema.parse(req.body);
  const automationProject = await projects.requireAutomationProject(req.user!, req.params.automationProjectId);
  res.status(201).json(await runs.triggerRun(req.user!, automationProject, data));
});

export const getAutomationExecutions = handler(async (req, res) => {
  const filters = listRunsQuerySchema.parse(req.query);
  const automationProject = await projects.requireAutomationProject(req.user!, req.params.automationProjectId);
  const { total, items } = await runs.listRuns(automationProject.id, filters);
  res.setHeader('X-Total-Count', String(total));
  res.json(items);
});

export const getAutomationExecution = handler(async (req, res) => {
  res.json(await runs.getRun(req.user!, req.params.executionId));
});

export const cancelExecution = handler(async (req, res) => {
  res.json(await runs.cancelRun(req.user!, req.params.executionId));
});
