// Mirrors requireRole() lists in apps/api/src/routes/*.routes.ts.
// UI hint only: the API enforces these against the DB role.
const PROJECT_CREATORS = ['ADMIN', 'QA_LEAD'];
const MODULE_CREATORS = ['ADMIN', 'QA_LEAD', 'QA_ENGINEER'];
const REQUIREMENT_CREATORS = ['ADMIN', 'QA_LEAD', 'QA_ENGINEER'];
const REQUIREMENT_LEADS = ['ADMIN', 'QA_LEAD'];
const RISK_CREATORS = ['ADMIN', 'QA_LEAD', 'QA_ENGINEER'];
// services/risks/workflow.ts ACCEPTING_ROLES.
const RISK_ACCEPTORS = ['ADMIN', 'QA_LEAD'];
const TEST_CASE_CREATORS = ['ADMIN', 'QA_LEAD', 'QA_ENGINEER'];
// automation.routes.ts `writers` (create automation project, trigger run).
const AUTOMATION_WRITERS = ['ADMIN', 'QA_LEAD', 'QA_ENGINEER'];
const AUTOMATION_PROJECT_DELETERS = ['ADMIN', 'QA_LEAD'];
// environment.routes.ts POST /:projectId/environments.
const ENVIRONMENT_CREATORS = ['ADMIN', 'QA_LEAD', 'QA_ENGINEER'];
// api-intelligence.routes.ts `writers` (create collection, create request).
const API_INTELLIGENCE_WRITERS = ['ADMIN', 'QA_LEAD', 'QA_ENGINEER'];
// Deleting an API collection or an environment removes everything inside it.
const API_COLLECTION_DELETERS = ['ADMIN', 'QA_LEAD'];
// defect.routes.ts `writers` (create + update defects).
const DEFECT_WRITERS = ['ADMIN', 'QA_LEAD', 'QA_ENGINEER'];
const DEFECT_DELETERS = ['ADMIN', 'QA_LEAD'];
const INTEGRATION_MANAGERS = ['ADMIN', 'QA_LEAD'];
// database-sentinel.routes.ts PUT .../database/connection (connection strings hold DB credentials).
const DATABASE_CONNECTION_MANAGERS = ['ADMIN', 'QA_LEAD'];
// database-sentinel.routes.ts `writers` (queries, schema, saved checks).
const DATABASE_QUERY_RUNNERS = ['ADMIN', 'QA_LEAD', 'QA_ENGINEER'];
const TEST_CYCLE_WRITERS = ['ADMIN', 'QA_LEAD', 'QA_ENGINEER'];

export const canCreateProject = (role: string | undefined) => !!role && PROJECT_CREATORS.includes(role);
/** project.routes.ts `leads`: edit and delete projects. */
export const canManageProjects = canCreateProject;
export const canCreateModule = (role: string | undefined) => !!role && MODULE_CREATORS.includes(role);
export const canCreateRequirement = (role: string | undefined) => !!role && REQUIREMENT_CREATORS.includes(role);
/** traceability.routes.ts / module.routes.ts `leads`: approve a requirement, delete requirements and modules. */
export const canLeadRequirements = (role: string | undefined) => !!role && REQUIREMENT_LEADS.includes(role);
export const canCreateRisk = (role: string | undefined) => !!role && RISK_CREATORS.includes(role);
export const canAcceptRisk = (role: string | undefined) => !!role && RISK_ACCEPTORS.includes(role);
export const canCreateTestCase = (role: string | undefined) => !!role && TEST_CASE_CREATORS.includes(role);
export const canManageAutomation = (role: string | undefined) => !!role && AUTOMATION_WRITERS.includes(role);
export const canDeleteAutomationProject = (role: string | undefined) => !!role && AUTOMATION_PROJECT_DELETERS.includes(role);
export const canCreateEnvironment = (role: string | undefined) => !!role && ENVIRONMENT_CREATORS.includes(role);
export const canManageApiIntelligence = (role: string | undefined) => !!role && API_INTELLIGENCE_WRITERS.includes(role);
export const canDeleteApiCollection = (role: string | undefined) => !!role && API_COLLECTION_DELETERS.includes(role);
export const canDeleteEnvironment = canDeleteApiCollection;
export const canManageDefects = (role: string | undefined) => !!role && DEFECT_WRITERS.includes(role);
export const canDeleteDefect = (role: string | undefined) => !!role && DEFECT_DELETERS.includes(role);
export const canManageOrganization = (role: string | undefined) => role === 'ADMIN';
// api-token.routes.ts `writers`.
export const canCreateApiToken = (role: string | undefined) => !!role && ['ADMIN', 'QA_LEAD', 'QA_ENGINEER'].includes(role);
export const canManageIntegrations = (role: string | undefined) => !!role && INTEGRATION_MANAGERS.includes(role);
export const canManageDatabaseConnection = (role: string | undefined) => !!role && DATABASE_CONNECTION_MANAGERS.includes(role);
export const canQueryDatabase = (role: string | undefined) => !!role && DATABASE_QUERY_RUNNERS.includes(role);
export const canManageTestCycles = (role: string | undefined) => !!role && TEST_CYCLE_WRITERS.includes(role);
/** test-cycle.routes.ts `leadsOrAdmins`: deleting a cycle deletes its recorded results. */
export const canDeleteTestCycle = (role: string | undefined) => !!role && ['ADMIN', 'QA_LEAD'].includes(role);
/** quality-gate.routes.ts `leadsAndAdmins` (thresholds) and `writers` (saved evaluations, Slack). */
export const canConfigureQualityGate = (role: string | undefined) => !!role && ['ADMIN', 'QA_LEAD'].includes(role);
export const canSaveGateEvaluation = (role: string | undefined) => !!role && ['ADMIN', 'QA_LEAD', 'QA_ENGINEER'].includes(role);
