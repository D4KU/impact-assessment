> **Superseded.** This is the stack description that came with the challenge. How the prototype is actually set up and run is in the [README](../README.md); where it differs from this file is listed in section 0 of the [design spec](DESIGN_SPEC.md).

# Setup: High-Level Impact Assessment app

Local development setup for the REMATIQ onsite challenge. The stack mirrors REMATIQ's own (TypeScript monorepo, React/Vite, Express, DBOS, PostgreSQL, Prisma, Langfuse), scaled down to run on one laptop.

> **Versions:** this document names tools, not exact versions. Install the latest stable release of each unless noted. Nothing here was installed or tested yet, so check each tool's docs when you run it, especially DBOS.

## 1. Stack at a glance

| Layer | Tool | Notes |
|---|---|---|
| Runtime | Node.js 20+ | LTS recommended |
| Package manager | pnpm (workspaces) | Enable via `corepack enable` |
| Monorepo | Turborepo | Runs `dev`, `build` and `lint` across packages |
| Language | TypeScript 5+ | Strict mode, shared config in `packages/config` |
| Frontend | React + Vite, Tailwind CSS, shadcn/ui | shadcn/ui stands in for REMATIQ's design system |
| Backend | Express | REST API in `apps/api` |
| Workflows | DBOS (`@dbos-inc/dbos-sdk`) | Durable "assess all articles" run, one step per article |
| Database | PostgreSQL (Docker) | Image `pgvector/pgvector:pg16`; pgvector is installed but unused in v1 |
| ORM | Prisma | Schema and migrations in `packages/db` |
| Validation | zod | Shared schemas in `packages/shared`, also used for LLM structured output |
| AI | Claude API (`@anthropic-ai/sdk`) | Behind a thin adapter, see section 6 |
| AI observability | Langfuse (cloud free tier) | One trace per article draft; optional |
| Logging | Winston | Optional |
| Export | ExcelJS | Hand-off export in the customer's Excel format |
| Dev tooling | Claude Code or Cursor | Keep short notes on how you used them for the presentation |

Deliberately out of scope for v1: Azure Blob Storage, Sentry, OpenTelemetry, SSO, multi-tenancy.

## 2. Prerequisites

| Tool | Check with |
|---|---|
| Node.js 20+ | `node -v` |
| pnpm | `corepack enable` then `pnpm -v` |
| Docker Desktop (running) | `docker --version` and `docker compose version` |
| Git | `git --version` |
| Claude API key (Anthropic Console, with credit added) | See section 6 |

Commands below are for PowerShell on Windows.

## 2b. Quick start (the scaffold already exists)

The monorepo skeleton is already in this folder. From the repo root:

```powershell
Copy-Item .env.example .env
pnpm install
pnpm db:up
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Then open http://localhost:5173. The page shows whether the API, the database and the seed data are connected. Sections 4.1 to 4.4 below explain how the scaffold was built and which packages it uses; you do not need to repeat them.

## 3. Repository layout

```
rematiq/
├── apps/
│   ├── web/            # React + Vite + Tailwind UI
│   └── api/            # Express API, DBOS workflows, LLM calls
├── packages/
│   ├── shared/         # zod schemas and types (profile, assessment, hand-off)
│   ├── db/             # Prisma schema, migrations, seed script
│   └── config/         # shared tsconfig and eslint config
├── data/
│   ├── eu-ai-act.json  # regulation parsed into chapters, sections, articles
│   ├── company-profile.bu-x.json   # illustrative BU-X context
│   └── sop-catalog.json            # illustrative processes and SOPs
├── docker-compose.yml
├── .env.example
├── package.json
├── pnpm-workspace.yaml
├── turbo.json
├── docs/               # INTRO.md, SETUP.md, DESIGN_SPEC.md, GLOSSARY.md, source material
└── .gitignore
```

## 4. One-time setup

### 4.1 Initialise the monorepo

```powershell
cd C:\Repos\rematiq
git init
pnpm init
```

`pnpm-workspace.yaml`:

```yaml
packages:
  - "apps/*"
  - "packages/*"
```

Root dev dependencies:

```powershell
pnpm add -D -w turbo typescript prettier
```

`turbo.json` (minimal):

```json
{
  "$schema": "https://turbo.build/schema.json",
  "tasks": {
    "dev": { "cache": false, "persistent": true },
    "build": { "dependsOn": ["^build"], "outputs": ["dist/**"] },
    "lint": {}
  }
}
```

### 4.2 Database (Docker)

`docker-compose.yml`:

```yaml
services:
  postgres:
    image: pgvector/pgvector:pg16
    container_name: rematiq-postgres
    environment:
      POSTGRES_USER: rematiq
      POSTGRES_PASSWORD: rematiq
      POSTGRES_DB: hlia
    ports:
      - "5432:5432"
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U rematiq -d hlia"]
      interval: 5s
      retries: 10

volumes:
  pgdata:
```

Start it:

```powershell
docker compose up -d
docker compose ps
```

If port 5432 is already used by a local Postgres, change the left side of the mapping (for example `5433:5432`) and update `DATABASE_URL`.

Reset everything (wipes all data):

```powershell
docker compose down -v
docker compose up -d
```

### 4.3 Environment variables

Copy `.env.example` to `.env` (never commit `.env`):

```
# Database
DATABASE_URL=postgresql://rematiq:rematiq@localhost:5432/hlia

# API
API_PORT=3001
WEB_ORIGIN=http://localhost:5173

# Claude API (from console.anthropic.com)
ANTHROPIC_API_KEY=
# Model used for article drafts, e.g. claude-sonnet-5-5
# Cheaper model for development runs, e.g. claude-haiku-5-5
LLM_MODEL=claude-sonnet-5-5

# Langfuse (optional; leave empty to disable tracing)
LANGFUSE_PUBLIC_KEY=
LANGFUSE_SECRET_KEY=
LANGFUSE_HOST=https://cloud.langfuse.com
```

### 4.4 Packages to install

Run each command from the repo root.

**Shared and database packages**

```powershell
pnpm --filter @hlia/shared add zod
pnpm --filter @hlia/db add @prisma/client
pnpm --filter @hlia/db add -D prisma tsx
```

**API (`apps/api`)**

```powershell
pnpm --filter api add express cors zod dotenv winston exceljs @dbos-inc/dbos-sdk
pnpm --filter api add @anthropic-ai/sdk langfuse
pnpm --filter api add -D @types/express @types/cors @types/node tsx
```

**Web (`apps/web`)**

```powershell
pnpm create vite apps/web --template react-ts
pnpm --filter web add tailwindcss @tailwindcss/vite
pnpm --filter web add @tanstack/react-query react-router-dom zod
```

Follow the shadcn/ui installer for Vite after Tailwind is in place (`pnpm dlx shadcn@latest init`) and add components as needed: table, dialog, sheet, badge, select, textarea, tabs. Check the shadcn docs for the current Tailwind setup, since it has changed between Tailwind versions.

### 4.5 Database schema and seed

Initial Prisma models to create in `packages/db/prisma/schema.prisma` (fields indicative):

| Model | Purpose |
|---|---|
| `CompanyProfile` | Name, regulatory roles (provider, deployer, importer...), product groups, product types, subject areas, process areas, functional areas (as JSON or related tables) |
| `Process` / `Sop` | Process taxonomy and the SOPs mapped to each process |
| `Regulation` / `Article` | Regulation, chapter, section, article number, title, text, parent grouping |
| `AssessmentRun` | One DBOS workflow execution: profile snapshot, prompt version, model, status |
| `ArticleDraft` | AI output per article and run: applicability, rationale, cited profile facts, functional areas, processes, confidence, open questions, trace id |
| `ReviewDecision` | Human decision per article: accepted or overridden values, comment, reviewer, timestamp |

The schema is already written in `packages/db/prisma/schema.prisma`. Apply it and load the seed data:

```powershell
pnpm db:migrate     # prompts for a migration name, e.g. init
pnpm db:seed        # loads data/*.json
```

These scripts read `DATABASE_URL` from the root `.env`.

## 5. Daily workflow

```powershell
docker compose up -d     # database
pnpm dev                 # Turborepo starts web and api
```

| Service | URL |
|---|---|
| Web | http://localhost:5173 |
| API | http://localhost:3001 |
| Prisma Studio | `pnpm --filter @hlia/db exec prisma studio` |

## 6. LLM provider

The app talks to the model only through one adapter in `apps/api/src/llm/`, so the provider can change without touching the rest of the code.

- **Provider:** Claude API. The brief allows any provider. Azure OpenAI is not used; REMATIQ runs it in production, so say in the deck that the adapter makes swapping providers a small change.
- **Getting a key:** API access is billed separately from a Claude.ai subscription. Create an account in the Anthropic Console, add credit, then create an API key and put it in `.env`.
- **Models:** use `claude-sonnet-5-5` for the real runs and `claude-haiku-5-5` while developing, to keep cost and latency down. Confirm the current model names in the Anthropic docs.
- **Structured output:** define one tool whose input schema is the assessment schema (generated from the zod schema), force the model to call it, then validate the result with zod. Check the Anthropic docs for the current recommended way.
- **Rules for every AI step:**
  - Validate output with the shared zod schema, and retry once on invalid output.
  - Offer the model only the functional areas and processes from the company profile, never free text.
  - Store the model name, prompt version and cited profile facts with every draft.
  - Send a Langfuse trace per article if keys are set.

## 7. Demo checklist

- [ ] `docker compose up -d` and the database is healthy
- [ ] Migration applied and seed data loaded
- [ ] `.env` has a working `ANTHROPIC_API_KEY` and credit on the account (test with one article before a full run)
- [ ] Full run finishes; one article re-run after answering an open question
- [ ] Excel export opens and matches the customer's column layout
- [ ] A fallback exists if the network fails: a saved run in the database to show

## 8. Troubleshooting

| Problem | Fix |
|---|---|
| `docker compose` cannot connect | Start Docker Desktop and wait until it says running |
| Port 5432 in use | Change the host port in `docker-compose.yml` and in `DATABASE_URL` |
| Prisma cannot connect | Run `docker compose ps` and check the container is healthy |
| `pnpm` not found | `corepack enable`, then reopen the terminal |
| Tailwind or shadcn styles missing | Check the Tailwind version against the shadcn docs; the setup differs between versions |
| DBOS errors on start | Check the DBOS TypeScript docs for the current config and the database it expects |
