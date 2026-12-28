# syntax=docker/dockerfile:1
# Production images. Build one with: docker build --target api|worker|web|migrate .
# docker-compose.prod.yml builds and connects all of them.

FROM node:24-bookworm-slim AS base
WORKDIR /app
# Prisma's engines link against OpenSSL.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

# Manifests only, so that dependencies are installed again only when these change.
FROM base AS manifests
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY frontend/package.json frontend/
COPY packages/ai-engine/package.json packages/ai-engine/
COPY packages/config/package.json packages/config/
COPY packages/database-sentinel/package.json packages/database-sentinel/
COPY packages/evidence-engine/package.json packages/evidence-engine/
COPY packages/playwright-engine/package.json packages/playwright-engine/
COPY packages/prisma/package.json packages/prisma/
COPY packages/shared/package.json packages/shared/
COPY tests/package.json tests/

FROM manifests AS deps
RUN npm ci
COPY packages packages
RUN npx prisma generate --schema=packages/prisma/schema.prisma

FROM deps AS build-server
COPY apps/api apps/api
COPY apps/worker apps/worker
RUN npm run build -w @proofloop/api && npm run build -w @proofloop/worker

FROM deps AS build-web
COPY frontend frontend
COPY docker docker
# Same origin as the web app: nginx forwards /api to the API container.
ENV VITE_API_URL=/api
RUN npm run build -w @proofloop/web && node docker/write-csp.mjs frontend/dist/index.html docker/nginx.conf /tmp/nginx.conf

# Install scripts are not needed at run time; the generated Prisma client comes from the deps stage.
FROM manifests AS prod-deps-api
RUN npm ci --omit=dev --ignore-scripts -w @proofloop/api
FROM manifests AS prod-deps-worker
RUN npm ci --omit=dev --ignore-scripts -w @proofloop/worker

FROM base AS runtime
ENV NODE_ENV=production
# A named volume mounted here takes over this owner.
RUN mkdir -p /data/evidence && chown -R node:node /data

FROM runtime AS api
COPY --from=prod-deps-api /app /app
COPY --from=deps /app/node_modules/.prisma node_modules/.prisma
COPY packages/prisma packages/prisma
COPY packages/shared packages/shared
COPY packages/evidence-engine packages/evidence-engine
COPY --from=build-server /app/apps/api/dist apps/api/dist
WORKDIR /app/apps/api
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/cluster.js"]

FROM docker:28-cli AS docker-cli

# Starts sandbox containers through the Docker API: see "Automation worker" in the README.
FROM runtime AS worker
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*
COPY --from=docker-cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=prod-deps-worker /app /app
COPY --from=deps /app/node_modules/.prisma node_modules/.prisma
COPY packages/prisma packages/prisma
COPY packages/shared packages/shared
COPY packages/evidence-engine packages/evidence-engine
COPY --from=build-server /app/apps/worker/dist apps/worker/dist
WORKDIR /app/apps/worker
USER node
# The container ends with the process; what can fail silently is the access to Docker.
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
  CMD ["docker", "version", "--format", "{{.Server.Version}}"]
CMD ["node", "dist/index.js"]

# One-shot job: applies the committed migrations. Needs the Prisma CLI, a development dependency.
FROM deps AS migrate
USER node
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy", "--schema=packages/prisma/schema.prisma"]

FROM nginxinc/nginx-unprivileged:1.29-alpine AS web
COPY --from=build-web /tmp/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build-web /app/frontend/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/healthz"]
