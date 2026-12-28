# Module completion plan

Working contract for the module teams. Each module has one owner. Shared foundation is already in place.

## Foundation (do not change without the coordinator)

| Piece | Location | Use |
|---|---|---|
| Schema | `packages/prisma/schema.prisma` | All new models and columns are already there. Read it first. |
| Vault | `@proofloop/shared` | `encryptSecret` / `decryptSecret` with a `VAULT_CONTEXT` entry (AES-256-GCM). Legacy plaintext still reads. |
| Audit trail | `apps/api/src/services/audit.service.ts` | `recordAudit(user, entry, tx)` inside the transaction of every create, update, delete. |
| Tenancy | `apps/api/src/utils/access.ts` | `findOwnProject`; foreign IDs answer 404. |
| Readable IDs | `apps/api/src/utils/sequence.ts` | `createWithSequentialId`; never `count + 1`. |
| LLM | `apps/api/src/services/llm-client.ts` | `completeJson` returns null when unavailable; every caller has a deterministic, honest fallback. |
| Dialog | `frontend/src/components/ui/confirm-dialog.tsx` | Every destructive action. |
| Router mounts | `apps/api/src/index.ts`, `frontend/src/App.tsx` | New route files and pages are already mounted. |

## Rules

1. Edit only the files your module owns. If you need a change elsewhere, report it instead.
2. Existing API responses may gain fields but not lose or rename any. List endpoints that return arrays keep returning arrays; paging uses `limit`/`offset` and `X-Total-Count` as in `defect.controller.ts`.
3. Controllers stay thin: parse with zod, check tenancy, call a service. Algorithms are pure functions in `services/<module>/`, unit tested in `apps/api/test/`.
4. Never invent data. No fabricated artifacts, scores, or pass rates. With nothing to measure, return `null` and say so in the UI.
5. Roles: VIEWER reads; ADMIN, QA_LEAD, QA_ENGINEER write; deleting a parent entity (project, module, requirement, collection, automation project) needs ADMIN or QA_LEAD.
6. No secrets in responses, logs or audit details. All outbound calls with user-supplied hosts go through `utils/ssrf-guard.ts`.
7. UI: keyboard reachable, labelled controls, visible loading, empty and error states, works in both themes and at 1280 px and 390 px.
8. No `any`, no empty `catch`, no new dependencies.

## Modules

| # | Module | Scope |
|---|---|---|
| 1 | Settings & Access | Invitations, reactivation, API tokens, audit log viewer, password policy, logout everywhere |
| 2 | Requirement Intelligence | Requirement and module edit/delete, acceptance criteria, status workflow, quality analysis, traceability |
| 3 | Risk Analysis | Edit/delete, status, residual risk, heat map |
| 4 | Test Case Studio | Edit/delete/duplicate, tags, filters, CSV import/export |
| 5 | Automation Lab | Edit/delete, cancel, recovery of lost runs, run history paging, secret decryption in the worker |
| 6 | API Intelligence | Edit/delete/reorder, collection runs, assertion results, environments and encrypted variables, OpenAPI import |
| 7 | AI QA Brain | Provider client, reviewed generation, duplicate detection, script generation |
| 8 | Defect Intelligence | Workflow, comments, history, filters, duplicates, trends |
| 9 | Evidence Explorer | Real artifact capture, storage and authorized download |
| 10 | Root Cause Analyzer | Failure classification from real logs and results, clustering |
| 11 | Regression Intelligence | Risk-based test selection, flakiness, test cycles |
| 12 | Release Quality Gate | Pass rate and coverage criteria, saved evaluations, CI endpoint |
| 13 | Reports | Correct metrics, date ranges, CSV export, printable view |
| 14 | Integrations | Encrypted credentials, Jira two-way sync, delivery reliability |
| 15 | Database Sentinel | Saved data checks, encrypted connections, parser-based guard |
| 16 | Dashboard & Platform | Project edit/delete, real dashboard, CI, containers, documentation |

## Verification

```bash
npm test                                   # unit tests, all workspaces
node scripts/check.mjs api web worker      # type checks (queued, two at a time)
node scripts/e2e.mjs defects-api defects-ui  # chosen specs on an isolated stack
node scripts/e2e.mjs --shards=2            # full suite
```
