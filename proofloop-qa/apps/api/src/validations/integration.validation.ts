import { z } from 'zod';
import { REDACTED } from '../utils/redact';

export const INTEGRATION_TYPES = ['JIRA', 'SLACK'] as const;
export const integrationTypeEnum = z.enum(INTEGRATION_TYPES, {
  errorMap: () => ({ message: 'Invalid integration type. Must be JIRA or SLACK' }),
});

/** Path parameter: "slack" or "jira". */
export const integrationTypeParam = z.object({ type: z.string().toUpperCase().pipe(integrationTypeEnum) });

const parseUrl = (value: string) => (URL.canParse(value) ? new URL(value) : null);
const isHttpUrl = (value: string) => ['http:', 'https:'].includes(parseUrl(value)?.protocol ?? '');

/** Blank, missing or the mask of a response: the stored value is kept. */
const secretSchema = z
  .string()
  .trim()
  .max(4096)
  .nullish()
  .transform((value) => (value && value !== REDACTED ? value : undefined));

const webhookUrlSchema = secretSchema.refine((value) => value === undefined || isHttpUrl(value), {
  message: 'Must be a valid HTTP or HTTPS URL',
});

/** The API token is sent with every request to this host, so plain http is refused. */
const jiraHostSchema = z
  .string()
  .trim()
  .min(1, 'URL is required')
  .max(2048)
  .refine((value) => parseUrl(value)?.protocol === 'https:', { message: 'Must be a valid HTTPS URL' })
  .refine((value) => !parseUrl(value)?.username && !parseUrl(value)?.password, { message: 'The URL must not contain credentials' })
  .transform((value) => {
    const { origin, pathname } = new URL(value);
    return origin + pathname.replace(/\/+$/, '');
  });

const jiraConnection = {
  jiraHost: jiraHostSchema,
  jiraEmail: z.string().trim().email('Valid email is required'),
  jiraApiToken: secretSchema,
  jiraProjectKey: z.string().trim().toUpperCase().min(1, 'Jira Project Key is required').max(100),
};

export const upsertSlackIntegrationSchema = z.object({
  enabled: z.boolean().default(true),
  webhookUrl: webhookUrlSchema,
  channel: z.string().trim().max(100).optional().nullable(),
});

export const upsertJiraIntegrationSchema = z.object({
  enabled: z.boolean().default(true),
  ...jiraConnection,
  jiraIssueType: z.string().trim().min(1).max(100).default('Bug'),
});

export const testSlackSchema = z.object({ webhookUrl: webhookUrlSchema });
export const testJiraSchema = z.object(jiraConnection);

export const toggleIntegrationSchema = z.object({ enabled: z.boolean() });

/** The defect status is taken over from Jira only when the request asks for it. */
export const syncDefectSchema = z.object({ applyStatus: z.boolean().default(false) });
export const syncProjectSchema = syncDefectSchema.extend({ cursor: z.string().uuid().optional() });

export const syncDefectsQuerySchema = z.object({
  linked: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export type UpsertSlackIntegrationInput = z.infer<typeof upsertSlackIntegrationSchema>;
export type UpsertJiraIntegrationInput = z.infer<typeof upsertJiraIntegrationSchema>;
export type TestSlackInput = z.infer<typeof testSlackSchema>;
export type TestJiraInput = z.infer<typeof testJiraSchema>;
