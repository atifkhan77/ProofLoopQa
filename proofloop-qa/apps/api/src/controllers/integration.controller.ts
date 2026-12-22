import { Response } from 'express';
import type { Project } from '@proofloop/prisma';
import { prisma } from '../db';
import { AuthRequest } from '../middlewares/auth.middleware';
import { sendSlackWebhook, testJiraConnection } from '../services/integration.service';
import { toIntegrationView } from '../services/integrations/credentials';
import { configError, notFound, sendIntegrationError } from '../services/integrations/integration-error';
import * as jiraSync from '../services/integrations/jira-sync.service';
import * as settings from '../services/integrations/settings.service';
import { findOwnProject } from '../utils/access';
import {
  integrationTypeParam,
  syncDefectSchema,
  syncDefectsQuerySchema,
  syncProjectSchema,
  testJiraSchema,
  testSlackSchema,
  toggleIntegrationSchema,
  upsertJiraIntegrationSchema,
  upsertSlackIntegrationSchema,
} from '../validations/integration.validation';

type Handler = (req: AuthRequest, res: Response) => Promise<void>;

/** Maps every failure to its response, so that the handlers below hold only the success path. */
const handler = (run: Handler): Handler => async (req, res) => {
  try {
    await run(req, res);
  } catch (error) {
    sendIntegrationError(error, res);
  }
};

async function requireProject(req: AuthRequest): Promise<Project> {
  const project = await findOwnProject(req.params.projectId, req.user!.organizationId);
  if (!project) throw notFound('Project');
  return project;
}

export const getProjectIntegrations = handler(async (req, res) => {
  const project = await requireProject(req);
  const integrations = await prisma.integration.findMany({ where: { projectId: project.id } });
  const canManage = req.user!.role === 'ADMIN' || req.user!.role === 'QA_LEAD';
  res.json(integrations.map((integration) => toIntegrationView(integration, canManage)));
});

// The routes below that return settings admit only roles that may manage them.

export const upsertSlackIntegration = handler(async (req, res) => {
  const data = upsertSlackIntegrationSchema.parse(req.body);
  const project = await requireProject(req);
  res.json(toIntegrationView(await settings.saveSlack(req.user!, project.id, data), true));
});

export const upsertJiraIntegration = handler(async (req, res) => {
  const data = upsertJiraIntegrationSchema.parse(req.body);
  const project = await requireProject(req);
  res.json(toIntegrationView(await settings.saveJira(req.user!, project.id, data), true));
});

export const toggleIntegration = handler(async (req, res) => {
  const { type } = integrationTypeParam.parse(req.params);
  const { enabled } = toggleIntegrationSchema.parse(req.body);
  const project = await requireProject(req);
  res.json(toIntegrationView(await settings.setEnabled(req.user!, project.id, type, enabled), true));
});

export const deleteIntegration = handler(async (req, res) => {
  const { type } = integrationTypeParam.parse(req.params);
  const project = await requireProject(req);
  await settings.deleteIntegration(req.user!, project.id, type);
  res.status(204).end();
});

/** The project matters only for stored credentials: values from the form can be tested before a save. */
export const testSlackIntegration = handler(async (req, res) => {
  const { webhookUrl } = testSlackSchema.parse(req.body);
  const url = webhookUrl ?? (await settings.storedWebhook((await requireProject(req)).id));
  const result = await sendSlackWebhook(url, {
    text: '👋 Test notification from ProofLoop QA Platform! Slack webhook integration is working properly.',
  });
  if (!result.success) throw configError(result.error || 'Failed to send test message to Slack');
  res.json({ message: 'Slack test notification sent successfully' });
});

export const testJira = handler(async (req, res) => {
  const data = testJiraSchema.parse(req.body);
  const { jiraHost, jiraEmail, jiraApiToken, jiraProjectKey } = data;
  const access = jiraApiToken
    ? { jiraHost, jiraEmail, jiraApiToken }
    : await settings.storedJiraAccess((await requireProject(req)).id, data);
  const result = await testJiraConnection({ ...access, jiraProjectKey });
  if (!result.success) throw configError(result.error || 'Failed to connect to Jira');
  res.json({ message: 'Jira connection verified successfully' });
});

/** Creates the issue when the defect has none; otherwise reads the status of the linked issue. */
export const syncDefectToJira = handler(async (req, res) => {
  const { projectId, defectId } = req.params;
  const { applyStatus } = syncDefectSchema.parse(req.body ?? {});
  const defect = await prisma.defect.findFirst({
    where: { id: defectId, projectId, project: { organizationId: req.user!.organizationId } },
  });
  if (!defect) throw notFound('Defect');

  if (!defect.jiraTicketId) {
    const { issueKey, created } = await jiraSync.pushDefect(req.user!, projectId, defect);
    res.json({ success: true, jiraTicketId: issueKey, created });
    return;
  }
  const config = await jiraSync.loadJiraConfig(projectId);
  const pulled = await jiraSync.pullDefect(req.user!, config, defect, applyStatus);
  res.json({ success: true, created: false, ...pulled });
});

export const syncProjectFromJira = handler(async (req, res) => {
  const options = syncProjectSchema.parse(req.body ?? {});
  const project = await requireProject(req);
  res.json(await jiraSync.pullProject(req.user!, project.id, options));
});

export const getSyncDefects = handler(async (req, res) => {
  const query = syncDefectsQuerySchema.parse(req.query);
  const project = await requireProject(req);
  const { total, items } = await jiraSync.listSyncDefects(project.id, query);
  res.setHeader('X-Total-Count', String(total));
  res.json(items);
});
