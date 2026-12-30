# ProofLoop QA

A web application for quality engineering teams: requirements, risks, test cases, test cycles, Playwright automation, API tests, defects and release gates in one place, with traceability between them.

Built with React 19, Express 4, Prisma 6 on PostgreSQL 16, BullMQ on Redis 7, and Playwright.

## Modules

| Area | What it does |
|---|---|
| Dashboard | Open defects, coverage, pass rate, active cycles and last automation run per project, computed from recorded data |
| Requirement Intelligence | Modules, requirements, acceptance criteria, quality analysis, traceability matrix |
| Risk Analysis | Probability × impact scoring, residual risk, heat map |
| Test Case Studio, test cycles, Regression Intelligence | Test cases with steps, CSV import and export, cycles and recorded results, test selection |
| Automation Lab, Evidence Explorer, Root Cause Analyzer | Playwright runs in Docker sandboxes, their results and failure analysis |
| API Intelligence | Collections, assertions, environments and variables, OpenAPI import |
| AI QA Brain | Drafts of test cases and scripts for review; works without an AI provider using templates |
| Defect Intelligence, Integrations | Defect workflow, comments, trends, Jira and Slack |
| Release Quality Gate, Reports | Go / no-go evaluation against thresholds, reports |
| Database Sentinel | Read-only queries and saved data checks against your databases |
| Settings | Members and roles, invitations, API tokens, audit log |

## Architecture

```
Browser ──> Web app (React, Vite)  :5173
              │ REST, JWT session or API token, role based
              ▼
            API (Express)          :4000 ──> PostgreSQL :5433
              │ queues runs
              ▼
            Redis (BullMQ)         :6380
              │
              ▼
            Worker ──> Docker: one throwaway Playwright container per run
```

The ports are those of the development setup.

```
.
├── frontend                 Web app (React, Vite) and its unit tests
├── apps/api                 REST API (Express)
├── apps/worker              Runs Playwright tests in Docker containers
├── backend-fastapi          FastAPI service: REST API /api/v1, not used by the web app yet
├── packages/prisma          Database schema, client, seed and maintenance scripts
├── packages/shared          Encryption of stored secrets, token hashing
├── packages/evidence-engine Storage and integrity checks of run artifacts
├── tests/e2e                Playwright end-to-end tests
├── scripts                  Type check and end-to-end test runners
├── docs                     Module plan, issue log, audit reports
├── docker, Dockerfile       Production images of the Node services
├── docker-compose.yml       PostgreSQL (one per backend) and Redis for development
├── docker-compose.prod.yml  Complete production stack
├── Makefile                 Shortcuts for Docker Compose and the FastAPI service
├── package.json             npm workspaces root
├── .agents/, AGENTS.md      Rules for AI agents working in this repository
└── .github/workflows/ci.yml Continuous integration
```

`packages/ai-engine`, `config`, `database-sentinel` and `playwright-engine` are empty placeholders. That functionality lives in `apps/api/src/services` and `apps/worker/src`.

## Run it locally

You need Node.js 20 or newer (CI uses 24) and Docker. In development only PostgreSQL and Redis run in containers; the API, the web app and the worker run on your machine.

```bash
npm install
cp .env.example .env      # then set JWT_SECRET, e.g. to the output of: openssl rand -hex 32
npm run infra:up          # PostgreSQL on 5433, Redis on 6380
npm run db:generate       # Prisma client
npm run db:migrate        # creates the tables in the development database
npm run dev               # API, web app and worker
```

A database that was created with `npm run db:push` has no migration history, so `db:migrate` refuses it. Back it up first. If it has the version 1.0.0 schema, mark that state as applied and then migrate:

```bash
npx prisma migrate resolve --applied 0_init --schema=packages/prisma/schema.prisma
npm run db:migrate
```

Open <http://localhost:5173> and register: the first user of a new organization is its administrator.

Optional demo data. The script expects an organization named "ProofLoop Inc" with the user `admin@proofloop.qa`, so register those first:

```bash
node packages/prisma/scripts/seed-demo-data.cjs
```

### FastAPI service

`backend-fastapi` has its own PostgreSQL 16, the Compose service `fastapi-db`: port 5434 on your machine, `fastapi-db:5432` inside Docker. It shares nothing with the database of the Node services. You need Python 3.12 or newer (developed with 3.14). In PowerShell:

```powershell
docker compose up -d --wait fastapi-db
cd backend-fastapi
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Replaces the public placeholders with random keys; without them nothing starts.
foreach ($name in 'JWT_SECRET_KEY', 'WEBHOOK_ENCRYPTION_KEY') {
    $key = python -c "import secrets; print(secrets.token_hex(32))"
    (Get-Content .env) -replace "^$name=.*", "$name=$key" | Set-Content .env
}
alembic upgrade head
pytest
```

The tests run against `fastapi-db`. Each one is a transaction that is rolled back, so your data stays as it is.

To start the API on <http://localhost:8000/docs>:

```powershell
# DATABASE_URL in .env is the address inside Docker; on your machine the API needs the one Alembic uses.
$env:DATABASE_URL = (Get-Content .env) -match '^ALEMBIC_DATABASE_URL=' -replace '^ALEMBIC_DATABASE_URL='
uvicorn app.main:app --reload
```

`POST /api/v1/auth/register` creates an organization and its first user, an admin. `POST /api/v1/auth/login` returns an access token, which every other `/api/v1` route needs as `Authorization: Bearer <token>`. In `/docs`, paste it under Authorize.

| Role | May |
|---|---|
| `viewer` | read |
| `editor` | also create and change projects, environments, executions and release gates |
| `admin` | also delete projects and manage webhooks |

Everybody sees only their own organization; records of others return 404, like unknown ones. Role changes and deactivation apply at once, also to tokens already issued.

#### Webhooks

When a release gate blocks, the service sends a `release_gate.failed` event to every active webhook of the organization. `POST /api/v1/webhooks` creates one and shows its signing secret, only this once; `POST /api/v1/webhooks/{id}/ping` sends a test event; `GET /api/v1/webhooks/{id}/deliveries` lists the results.

To check that an event is genuine, compute the HMAC-SHA256 of the raw request body with the secret as text, and compare it in constant time with `X-ProofLoop-Signature`:

```python
expected = "sha256=" + hmac.new(secret.encode(), raw_body, hashlib.sha256).hexdigest()
genuine = hmac.compare_digest(expected, request.headers["X-ProofLoop-Signature"])
```

- An attempt may take 5 seconds. Timeouts, network errors, 429 and 5xx are retried up to 3 times, after 0.5, 1 and 2 seconds. Any other status than 2xx fails at once; redirects are not followed.
- A receiver can get an event twice, for example when its answer is lost. `X-ProofLoop-Delivery` stays the same for all attempts.
- Retries run in the API process. If it stops meanwhile, the delivery stays `failed` with "The delivery was interrupted" and is not resumed.
- URLs must point to public internet addresses, which is checked before every attempt. To try a receiver on your own machine, set `WEBHOOK_ALLOW_LOOPBACK=true`, in development only.

#### Limits

Login and registration have no rate limit yet, so do not expose the API to the internet.

`GET /health` answers as long as the process runs; `GET /ready` returns 503 while the database is unreachable. Logs are one JSON object per line. Their `request_id` is also in the response header `X-Request-ID`, which a caller may set.

After changing `app/db/models.py`, run `alembic revision --autogenerate -m "what changed"` and read the generated file before applying it. Autogenerate does not drop enum types in `downgrade()`; add that by hand, as the first migration does.

To use another password, set `FASTAPI_POSTGRES_PASSWORD` in the root `.env` and the same password in both URLs in `backend-fastapi/.env`. PostgreSQL reads it only when it creates the volume.

## Configuration

`.env.example` lists the settings with comments. The important ones:

- **`JWT_SECRET`** signs sessions; at least 32 random characters. The API does not start without it.
- **`ENCRYPTION_KEY`** encrypts stored credentials (secret variables, database connections, Jira tokens, Slack webhooks) with AES-256-GCM. 32 bytes as hex or base64, the same for the API and the worker. It is required with `NODE_ENV=production`; in development a key is derived from `JWT_SECRET`. Back it up separately from the database: without it those values are lost.
- **`TRUST_PROXY`** is the number of reverse proxies in front of the API. Login rate limits depend on the client address, so a wrong value either lets clients forge it or puts everybody into one limit.

### AI provider

Optional. Without a usable provider, or when it fails, the AI features use templates and rules and say so.

| `AI_PROVIDER` | Needs | Default `AI_MODEL` |
|---|---|---|
| `openai` | `AI_API_KEY` | `gpt-4o-mini` |
| `anthropic` | `AI_API_KEY` | `claude-opus-5-6` |
| `local` (any OpenAI-compatible server) | `AI_BASE_URL` and `AI_MODEL`, no key | none |

- Change `AI_MODEL` together with `AI_PROVIDER`. `.env.example` presets `gpt-4o-mini`, which only OpenAI has. An empty value selects the default above.
- `claude-opus-5-6` requires 30-day data retention at Anthropic. Organizations with zero data retention have to set another model, for example `claude-opus-5-5`; otherwise every request fails and the templates are used.
- `AI_GENERATION_RATE_LIMIT` limits generation requests per organization in 10 minutes (default 20).

### Encrypting older secrets

Rows written before encryption existed hold plaintext, which the app still reads. To encrypt them, back up the database, then:

```bash
node packages/prisma/scripts/encrypt-secrets.cjs           # dry run: prints counts, never values
node packages/prisma/scripts/encrypt-secrets.cjs --apply
```

It can be repeated safely, and it refuses to write if existing values cannot be read with the current key.

## Tests

Run in the repository root:

```bash
npm test                                     # unit tests, all workspaces (the FastAPI tests: see above)
npm run lint
node scripts/check.mjs api web worker        # type checks
node scripts/e2e.mjs defects-api defects-ui  # chosen end-to-end specs
node scripts/e2e.mjs                         # full end-to-end suite; --shards=2 splits it over two stacks
```

End-to-end tests need `npm run infra:up` and, once, `npx playwright install chromium`. The script starts its own API, web app and worker on separate ports with a separate database (`proofloop_e2e_<n>`), so the development data is not touched. The worker specs also need Docker and pull a Playwright image of about 2 GB.

CI runs all of this, but not yet the FastAPI tests, for every pull request, plus `npm audit` for production dependencies, a check that the migrations match the schema, and a build of the production images.

## Production

`docker-compose.prod.yml` builds and runs PostgreSQL, Redis, a one-shot migration job, the API, the web app (nginx: static files, security headers, `/api` forwarded to the API) and, on request, the automation worker. The app containers run without root, without Linux capabilities and with a read-only file system. The migration job applies `packages/prisma/migrations`.

1. Create `.env.production` (ignored by Git). The stack does not start while one of these is missing:

   ```bash
   POSTGRES_PASSWORD=   # openssl rand -hex 32
   REDIS_PASSWORD=      # openssl rand -hex 32
   JWT_SECRET=          # openssl rand -hex 32
   ENCRYPTION_KEY=      # openssl rand -hex 32
   FRONTEND_URL=https://qa.example.com
   ```

   Optional settings are listed in `.env.example`.

2. Start it. Always pass `--env-file`; otherwise Compose reads the development `.env`.

   ```bash
   docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
   ```

3. Put a TLS-terminating reverse proxy in front of `127.0.0.1:8080`, let it send HSTS, and set `TRUST_PROXY=2` (your proxy plus the web container).

PostgreSQL and Redis publish no ports. You are responsible for backups of the `postgres_data` and `evidence` volumes and of `ENCRYPTION_KEY`. The API and the worker share the `evidence` volume, where run artifacts are stored (`EVIDENCE_STORAGE_DIR`, kept for `EVIDENCE_RETENTION_DAYS`, default 30); on separate hosts it has to be shared storage.

### Automation worker

```bash
# DOCKER_GID in .env.production: stat -c %g /var/run/docker.sock
docker compose --env-file .env.production -f docker-compose.prod.yml --profile automation up -d --build
```

The worker is off by default because of two risks that you should accept knowingly:

**The Docker socket.** The worker starts one container per run, so it needs `/var/run/docker.sock`. Access to that socket is equivalent to root on the Docker host: whoever takes over the worker process controls the host and every container on it, including the database. Running the worker without root and with a read-only file system does not change that. The test code itself never gets the socket. For anything beyond a trusted team, run the worker on a separate, disposable host, or give it a rootless Docker daemon.

**Test code is untrusted code.** Repositories and generated scripts run in throwaway containers without capabilities, with limits on memory, CPU and processes, and without the app's secrets; they do receive the variables of the environment they test. By default, however, the sandbox network has no egress filter: test code can reach the internet, your local network, cloud metadata services, and every port published on the Docker host. Before running tests you do not fully trust:

- Create a Docker network with egress rules (for example rules in the host's `DOCKER-USER` iptables chain that block private ranges, `169.254.0.0/16` and the host, or a filtering proxy) and name it in `SANDBOX_NETWORK`.
- Publish nothing on the Docker host that has no authentication of its own.

What remains even then: containers share the host's kernel, so a kernel or Docker vulnerability can break the isolation, and test code can send the variables it receives to any destination that the egress rules allow. Use test accounts with few rights, never production credentials.

Clone URLs may only point to public addresses. List internal Git servers in `REPOSITORY_ALLOWED_HOSTS`. `WORKER_MAINTENANCE_INTERVAL_MS` (default 30000) sets how often runs lost in a crash and leftover containers are cleaned up.

## Contributing

`AGENTS.md` and `.agents/rules` hold the binding rules for code and tests, `docs/MODULE-PLAN.md` the module overview, and `docs/ISSUE-LOG.md` the history of known issues and the reasons for unusual code.

## License

MIT
