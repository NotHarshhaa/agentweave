# One image for the API, the worker, the dashboard and the migration. docker-compose.yml says which
# of them a container runs.

FROM node:24-slim AS build
ENV CI=true COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1
WORKDIR /app
RUN corepack enable

# Downloads the dependencies again only when the lockfile changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch

COPY . .
RUN pnpm install --offline --frozen-lockfile
RUN pnpm turbo run build --filter=@agentweave/api --filter=@agentweave/worker --filter=@agentweave/dashboard
# Leaves out what only the build needs.
RUN rm -rf .turbo node_modules apps/*/node_modules packages/*/node_modules examples/*/node_modules apps/dashboard/.next/cache \
  && pnpm install --offline --frozen-lockfile --prod \
    --filter "@agentweave/api..." --filter "@agentweave/worker..." --filter "@agentweave/dashboard..."

FROM node:24-slim
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=build /app ./
COPY --chmod=755 docker/bin/ /usr/local/bin/
USER node
