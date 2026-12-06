# API image. Build context is the repository root:  docker compose build api
# The reference Excel (eval/) and the docs are kept out of the context by .dockerignore.
FROM node:22-slim

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && npm install -g pnpm@11.5.0

WORKDIR /app

# manifests first, so the dependency layer is cached between code changes
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/
COPY packages/eval/package.json packages/eval/
# the Prisma schema is needed at install time: the db package generates its client in postinstall
COPY packages/db/prisma packages/db/prisma
RUN pnpm install --frozen-lockfile --filter "api..."

COPY packages/db packages/db
COPY packages/shared packages/shared
COPY apps/api apps/api
COPY data data

ENV DATA_DIR=/app/data API_PORT=3001
EXPOSE 3001

# create the tables, load the regulations (both idempotent), then start
# --accept-data-loss: a database from an earlier version of the prototype is brought to the current schema even
# where a table was dropped. The demo state is rebuilt with `demo:prepare`; a product would use migrations.
CMD ["sh", "-c", "pnpm --filter @hlia/db exec prisma db push --skip-generate --accept-data-loss && pnpm --filter @hlia/db exec tsx src/seed.ts && pnpm --filter api run start"]
