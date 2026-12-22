import { Router } from 'express';
import {
  deleteIntegration,
  getProjectIntegrations,
  getSyncDefects,
  syncDefectToJira,
  syncProjectFromJira,
  testJira,
  testSlackIntegration,
  toggleIntegration,
  upsertJiraIntegration,
  upsertSlackIntegration,
} from '../controllers/integration.controller';
import { authenticate, requireRole } from '../middlewares/auth.middleware';

const router = Router();
const adminsOrLeads = requireRole(['ADMIN', 'QA_LEAD']);
const writers = requireRole(['ADMIN', 'QA_LEAD', 'QA_ENGINEER']);

router.get('/projects/:projectId/integrations', authenticate, getProjectIntegrations);
router.put('/projects/:projectId/integrations/slack', authenticate, adminsOrLeads, upsertSlackIntegration);
router.put('/projects/:projectId/integrations/jira', authenticate, adminsOrLeads, upsertJiraIntegration);
router.patch('/projects/:projectId/integrations/:type', authenticate, adminsOrLeads, toggleIntegration);
router.delete('/projects/:projectId/integrations/:type', authenticate, adminsOrLeads, deleteIntegration);
router.post('/projects/:projectId/integrations/slack/test', authenticate, adminsOrLeads, testSlackIntegration);
router.post('/projects/:projectId/integrations/jira/test', authenticate, adminsOrLeads, testJira);
router.get('/projects/:projectId/integrations/jira/defects', authenticate, getSyncDefects);
router.post('/projects/:projectId/integrations/jira/sync', authenticate, writers, syncProjectFromJira);
router.post('/projects/:projectId/defects/:defectId/jira-sync', authenticate, writers, syncDefectToJira);

export default router;
