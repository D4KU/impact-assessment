# HLIA: guide for coding agents

High-Level Impact Assessment prototype (REMATIQ case study). Given a regulation and a company it decides which articles concern the company, which business units, functions and processes, lets a person correct each step, and hands the result on. TypeScript pnpm monorepo: Express API, React UI, Postgres via Prisma. The model is **mocked by default**: every prompt, schema and call is real, the answers come from keyword heuristics.

Windows is the main dev machine (repo at `C:\Repos\RematiqCaseStudy`). Use `pnpm` and Node scripts; no bash-only tooling.

## Commands

| Command | Use |
|---|---|
| `pnpm setup:dev` | First time or after trouble: `.env`, install, Postgres (Docker, waits until healthy), schema push, seed regulations, demo state. `--no-demo` skips the demo state |
| `pnpm dev` | API http://localhost:3001 and UI http://localhost:5173, hot reload. Only Postgres runs in Docker |
| `pnpm db:reset` | Wipe the database and run the whole setup again |
| `pnpm check` | **The definition of "done"**: typecheck, unit tests, leak check, smoke test (needs Docker) |
| `pnpm check:fast` | The same without the smoke test. Seconds; run it after every small change |
| `pnpm typecheck` | `tsc` in every package |
| `pnpm test` / `pnpm test:watch` | Unit tests (vitest), files next to the code as `*.test.ts`. No database needed |
| `pnpm smoke` | End-to-end on the mock: throwaway database, real `demo:prepare`, assertions, comparison with `scripts/smoke-baseline.json`. `--update` records a new baseline |
| `pnpm demo:prepare` | Rebuilds the demo state through the real services (company, documents, scope, regulation facts, run over all 126 articles). `--until=org\|company\|run`. Needs a seeded DB, not a running API |
| `pnpm eval:leakcheck` | Fails if wording from the reference Excel appears in prompts, mock, schemas or sample data |
| `pnpm eval` | Applicability agreement with the reference Excel. Needs the API running and a finished run. Writes `eval/out/` |
| `pnpm db:push` / `pnpm db:seed` | Apply the Prisma schema / load `data/regulations/*.json` (both idempotent) |
| `pnpm --filter @hlia/db run studio` | Prisma Studio |

Tests exist at two levels (below). `pnpm check` runs everything.

## Verification loop

Run `pnpm check:fast` after every small change (typecheck, unit tests, leak check) and `pnpm check` before calling a task done (the same plus the smoke test). The slash command `/verify` (or `/verify fast`) runs it and works through failures.

- **Unit tests** cover the pure logic: the mock provider through `generate()` with every output parsed by its zod schema, `tagFact` and the role regexes, `functionKey`, and the eval helpers (`referenceVerdict`, `isDev`, `normaliseLabel`). When you change that logic, add or adjust a test next to it. They need no database.
- **Smoke test** (`pnpm smoke`) drops and recreates a throwaway database `hlia_check` on the dev Postgres container (the dev database is not touched), forces the mock provider with no latency, runs the real `demo:prepare`, and asserts: the run finished over every article and annex, no model call failed schema validation, every article has a verdict, and every verdict letter equals `scripts/smoke-baseline.json`. A difference is listed as `Article 9: A -> NA`.
  - Intended change (prompt, mock, data): run `pnpm smoke --update` and commit the new baseline together with the change. Unintended: the list is the bug report.
  - The baseline holds this app's own verdicts only, never anything from the reference Excel.
- Touched verdict logic and want the agreement with the reference: start the API, `pnpm demo:prepare`, then `pnpm eval` and compare with the report in `eval/out/` (mock baseline: 49 of 65 agree, 75.4 %).
- **UI changes**: typecheck does not prove a layout works. Run `pnpm dev` and look.

## Layout and where things live

```
apps/api/src
  routes/index.ts       all HTTP routes (one file). Pattern: h(async (req) => ...), leadOnly("...") for lead-only actions, who(req) for the acting name
  services/             logic. By name: org (S0, structure, facts, scope), scope (S1 regulation facts), assess (article check),
                        run (in-process run engine: pause, resume, restart recovery), tree (check tree, status), review (human decisions,
                        stale marking), handoff (S5, S6), export (Excel), access (personas: lead vs function owner), context (loads inputs)
  llm/index.ts          runTask(): builds the prompt, calls the provider, validates with zod, retries once, stores every call
  llm/types.ts          TaskName, PromptDef, LlmProvider, and the input type of every step
  llm/prompts/          one file per step, each with a version string; shared.ts holds GROUND_RULES and the block builders
  llm/providers/        mock.ts (dispatcher), mock-steps/ (one file per step, shared.ts for what steps share), mock-knowledge.ts (keyword tables), ollama.ts, openai.ts (any OpenAI-compatible API: Gemini, OpenRouter, Groq, vLLM, ...). Register providers in llm/index.ts
  demo-prepare.ts       the demo-state script
  llm-check.ts          one tiny call to the configured model (pnpm llm:check), to validate endpoint, key and model
apps/web/src            App.tsx (layout), hooks.tsx (app state + react-query hooks), api.ts, components/
packages/shared/src     zod schemas of every model answer, PERSONAS. This is the contract between prompts, mock, services and UI
packages/db             prisma/schema.prisma, seed, EUR-Lex ingestion
packages/eval           eval.ts, leakcheck.ts, verdict.ts (pure rules, tested), reference.ts (the only code that opens the reference Excel)
data/                   regulations (parsed trees), demo-structure (company structure file, read first), demo-docs (invented sample documents)
scripts/                setup-dev.mjs, smoke.mjs, check.mjs (Node, run the same in PowerShell and Unix); smoke-baseline.json
docs/DESIGN_SPEC.md     design and decisions (see "Spec" below)
```

The pipeline, in order: S0 `structure_extraction` (the company structure file, read first, arrives as proposals; internal documents are refused until it exists), S0 `org_extraction` (internal documents, arrive as proposals), S1 `regulation_facts`, then per article S2 `company_check`, S3 `unit_check`, S4 `branch_check` (`CHECK_TASKS` in `llm/index.ts`), then S5 `handoff_scope` and S6 `notification` (both in `prompts/text-steps.ts`). A verdict may only cite company **facts** by id. What a company is under a regulation is itself a set of facts tagged with that regulation (spec D33).

Web app: `App.tsx` has the dark header (tabs 1 to 3 centred, model chip, persona menu) over three resizable columns: table of contents (`Library`), article text (`Reader`, toggled from the Library header, shown on every tab), and the tab panel. Unanswered questions are listed at the top of the Check tab, not in a tab of their own. `hooks.tsx` holds `regId`, `nodeId`, `tab` in a context; `useAct` invalidates all queries after any mutation, so no manual cache wiring. Tailwind v4 with hand-written components in `components/ui.tsx` (no shadcn install). The Organisation tab uses a container query to stack its columns when the panel is narrow.

## Recipe: add or change an AI step

1. Add the name to `TaskName` and an input type in `llm/types.ts`.
2. Add the output zod schema (and its type) to `packages/shared/src/index.ts`.
3. Add `llm/prompts/<step>.ts` as a `PromptDef` and export it from `prompts/index.ts`. `/meta` and the model drawer list prompts from those exports, so the UI needs no change. Use `GROUND_RULES` and the block builders from `prompts/shared.ts`. **Bump `version` whenever the prompt changes**: stored calls and the `reuse` cache are keyed on it.
4. Add `providers/mock-steps/<step>.ts` and a `case` for it in `providers/mock.ts` `generate()`; it must return schema-valid output from `req.input`. Put keyword tables in `mock-knowledge.ts`, helpers several steps use in `mock-steps/shared.ts`. Add a test for it in `mock.test.ts`.
5. Call it only through `runTask(def, input, { regNodeId })` from a service, never through a provider directly.
6. `LLM_MODEL_<STEP>` works without code. Document it in `.env.example` and add its pass-through line in `docker-compose.yml`, which lists every step by hand.
7. Run the verification loop.

New endpoint: logic in a service, thin route in `routes/index.ts`, `leadOnly` for anything that changes the assessment as a whole. New UI data: a hook in `hooks.tsx`, mutations through `useAct`.

## Rules

- **The reference Excel is off limits.** Never open, read, copy or quote anything in `eval/reference/`, and never put wording from it into prompts, mock, schemas or sample data. Only `packages/eval` opens it. It stays out of Docker builds via `.dockerignore`. Run `pnpm eval:leakcheck` after touching prompts, mock, schemas or data.
- **Do not tune against the held-out split.** `eval.ts` prints only totals for it. Only the development-split disagreements may inform prompt or mock work. The reference assesses a different company, so its agreement is a plausibility check, not accuracy.
- **Keep the mock working.** It is the default provider and the demo runs on it. Every step must stay schema-valid on the mock.
- **Human decisions survive re-checks** (spec D29, D39). Do not overwrite a person's override, a fact they edited, or a verification. A re-check that changes a verdict withdraws the article's verification.
- **Prompts stay grounded**: facts are cited by id from the list given in the prompt; if the facts do not settle it, the answer is `needs_info` with one precise question.
- **Schema changes**: edit `packages/db/prisma/schema.prisma`, run `pnpm db:push` (no migrations; Docker uses `db push --accept-data-loss`), then `pnpm demo:prepare`. Prisma client regenerates on install, or run `pnpm --filter @hlia/db run generate`.
- Keep line endings as `.gitattributes` says. Tooling scripts are Node (`scripts/*.mjs`) so they run in PowerShell and Unix alike.
- Prefer editing existing services over new abstractions. Small changes, `pnpm typecheck` after each.

## Spec

`docs/DESIGN_SPEC.md` is long; do not read it whole. **Section 0 is authoritative; a later subsection beats an earlier one.** 0.2 says what is built, 0.3 and 0.5 hold the decisions (D-numbers), 0.4 what is not done, section 7 the prompts and the model layer (7.9: answer reuse), section 8 the reference Excel and taxonomy. `docs/SETUP.md` is superseded by the README.

## Known limits

No model has run (Ollama provider written, never run, so expect prompt work first). Upload takes text and Markdown only. No login: the persona in the top bar decides what is shown and allowed, which is a view, not security. The app sends no messages.
