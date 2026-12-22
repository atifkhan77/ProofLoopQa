import { handler } from '../services/automation/http';
import { requireAutomationProject } from '../services/automation/project.service';
import * as scripts from '../services/automation/script.service';
import { generateScriptSchema, updateScriptSchema } from '../validations/automation.validation';

export const getScripts = handler(async (req, res) => {
  const automationProject = await requireAutomationProject(req.user!, req.params.automationProjectId);
  res.json(await scripts.listScripts(automationProject.id));
});

export const generateScript = handler(async (req, res) => {
  const { testCaseId } = generateScriptSchema.parse(req.body);
  const automationProject = await requireAutomationProject(req.user!, req.params.automationProjectId);
  const { isNew, script } = await scripts.generateScript(req.user!, automationProject, testCaseId);
  res.status(isNew ? 201 : 200).json(script);
});

export const updateScript = handler(async (req, res) => {
  res.json(await scripts.updateScript(req.user!, req.params.scriptId, updateScriptSchema.parse(req.body)));
});

export const deleteScript = handler(async (req, res) => {
  await scripts.deleteScript(req.user!, req.params.scriptId);
  res.status(204).end();
});

export const downloadScript = handler(async (req, res) => {
  const script = await scripts.requireScript(req.user!, req.params.scriptId);
  // fileName is validated (no quotes or separators), safe in the header.
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${script.fileName}"`);
  res.send(script.code);
});
