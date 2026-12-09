# High-Level Impact Assessment (HLIA)

Prototype for the REMATIQ onsite challenge. Given a regulation and a company, it works out which articles concern the company, which business units, which functions and which processes, lets a person correct every step, and hands the result on: who has to look at what, and which SOPs go into the detailed assessment.

The thinking behind it is in [docs/DESIGN_SPEC.md](docs/DESIGN_SPEC.md). Section 0 of that document says what is built and what is not; sections 0.5 and 0.6 say what was simplified after two reviews and why.

**The model is mocked.** Every prompt, schema and model call is real and stored; the answers come from keyword heuristics until a model is switched on (see "Use a real model").

## Run it with Docker (Windows, macOS, Linux)

Needs Docker Desktop and nothing else. The commands are the same in PowerShell and in a Unix shell.

```bash
docker compose up --build -d
```

Then open http://localhost:8088. The first build takes a few minutes. The API creates its tables and loads the two regulations (EU AI Act, EU MDR) on start.

On start the API brings the database to the current schema with `prisma db push --accept-data-loss`. After an update that changes the schema this can drop demo data; run `demo:prepare` again. That is acceptable for a prototype and would be migrations in a product.

To fill the app with the demo state (Philips, four sample documents, Diagnosis & Treatment in scope, the facts on how Philips falls under the EU AI Act, all 126 articles checked):

```bash
docker compose exec api pnpm --filter api run demo:prepare
```

Stop it with:

```bash
docker compose down
```

Ports: UI 8088, API 3001, Postgres 5433. If one is taken, set `WEB_HOST_PORT` or `API_HOST_PORT` before `docker compose up`. `docker compose down -v` also deletes the database.

## The demo path by hand

1. **Organisation.** Import the company structure file (*Import*): the company, its segments, businesses, business units and product lines arrive as proposals, with the source named in the file. The card for internal documents below it switches on once the structure exists. Import the four sample documents; their extractions arrive as proposals with the quoted passage. Accept all (or one by one, correcting any proposal first with the pencil: *Save and accept*, or *Save, keep as proposal*), tick *Diagnosis & Treatment* to put its six business units in scope, continue to the check. Nothing is locked; the check reads the organisation as it stands.
2. **Overview: the check.** At the head of the Overview tab, let the model state how Philips falls under the regulation. The answer is a handful of plain facts ("is a provider through …", "is not a distributor"), shown once before the first run. They are kept in the Organisation tab, on the company, under "Under the EU AI Act": edit, remove or add one there if it is wrong. Then check all articles; verdicts tick into the table of contents. Starting the run is the sign-off.
3. **Overview: the verdict.** Open an article. Clicking an article in the table of contents does not open the article text here; expanding the collapsed "Article" strip does, as does a click on the current article in the bar under the top bar (on the Organisation and Hand-off tabs a click opens it). That bar steps to the previous or next article, also with the arrow keys (left or up goes back, right or down forward); space opens or closes the article text. The table of contents collapses to a strip too. The final verdict is on the right in the export's columns: a check or a cross for whether it applies, then the rationale, the functional areas and the processes impacted. It is a stack of versions, newest on top, each with its author and time; model versions are set apart and show the model's confidence. The owner of the assessment and the owners of functions the article concerns can edit the newest version: the rationale in its own field, functional areas and processes picked from dropdowns or typed in. Saving a change to any of the three adds a new version on top; older versions are read-only for everyone. Each version highlights what changed against the one below it. When the check behind the article changes, what happens depends on who wrote the latest version. If the model did, its new version goes on top. If a person did, checks over the whole regulation skip the article (a pencil marks it in the table of contents); someone with edit rights re-checks it on its own with "Re-check with the model", and the model's version waits on top as a proposal to confirm (it becomes the next version) or dismiss. That is the only confirmation: the model never overrides a person's edit by itself. The Excel export writes the newest version of each article and leaves waiting proposals out. An article counts as verified when a person wrote its latest version or accepted it as the model's proposal; a badge next to its title says which. Where the model's version is the only one, "Verify" on it takes it over as it stands: it becomes the person's, with every value kept.
   **Overview: Details.** While the model wrote the latest version, or proposes one, the switch "Verdict | Details" opens the layered check behind it. After a person's edit it is closed, as the verdict no longer rests on the tree alone. The first row gives the answer in words ("Applies to Royal Philips") with the reason and the facts it rests on. Below it the tree shows business units, functions and processes, each row with one line of reason. Click any row for its verdict: the cited facts and the confidence on the company and unit rows, what the decision was made from on function and process rows. Hover a row to exclude it or bring it back; deciding against the model asks for a short reason; revert returns to the model's verdict; "Check this branch" fills in what lies below a node you brought back.
4. **Questions.** Open questions appear at the head of the Overview tab, above the run status. Answer one (for example the device class of Image Guided Therapy Devices). The answer becomes a company fact, visible in the Organisation tab; the affected articles are marked, and "Re-check n · facts changed" in the "…" menu (a dot on it says a re-check is due; with an article open the menu sits in the article's header, next to its own Re-check) updates only those. If the answer changes how the company falls under the regulation, the re-check works that out first.
5. **Hand-off.** By function with owners, by process with SOPs, a project proposal for the detailed assessment, a drafted message per function owner to copy into your mail, and the Excel export.

6. **Another user.** Switch to Anita Rao in the top bar. She owns R&D in Computed Tomography and sees only the articles, rows, questions and hand-off of that function, and can only decide on its rows.

The chip "Mock model" in the top bar shows the eight prompts and the latest calls. "Model calls" on an article shows what was sent and what came back for that article.

`pnpm demo:prepare --until=org` stops after the organisation, `--until=company` after the regulation facts, to show the later steps live.

To try the correction loop: in the Organisation tab add "Royal Philips is also an importer" under "Under the EU AI Act", go back to Overview, re-check, and Article 23 (obligations of importers) applies. Change it to "is not an importer" and it no longer does.

## Develop on the host

Needs Node 22 or newer, pnpm 11 (`corepack enable`) and Docker Desktop. Only Postgres runs in Docker; the API and the UI run on the host with hot reload.

First time (creates `.env`, installs, starts Postgres and waits until it is healthy, pushes the schema, loads the regulations, builds the demo state):

```bash
pnpm setup:dev
```

Then, every time:

```bash
pnpm dev
```

UI on http://localhost:5173, API on http://localhost:3001. `pnpm setup:dev` stops the Docker `api` and `web` containers if they are running, since they would hold the same ports and database. It is safe to run again.

| Command | What it does |
|---|---|
| `pnpm setup:dev --no-demo` | Same as setup, without the demo state (faster) |
| `pnpm db:up` | Starts Postgres only and waits until it is healthy |
| `pnpm db:reset` | Wipes the database, then runs the whole setup again |
| `pnpm demo:prepare` | Resets the organisation and rebuilds the demo state through the same services the UI calls (`--scope="Diagnosis & Treatment"` names the segment to put in scope) |
| `pnpm llm:check` | Makes one tiny call to the configured model, to validate endpoint, key and model before a full run |
| `pnpm typecheck` | Type-checks every package |
| `pnpm check` | Typecheck, unit tests and smoke test (the smoke test needs Docker). `pnpm check:fast` leaves the smoke test out |
| `pnpm test` | Unit tests (vitest) |
| `pnpm smoke` | Runs the whole pipeline on the mock against a throwaway database and compares the verdicts with `scripts/smoke-baseline.json` (`--update` records a new baseline) |
| `pnpm ingest` | Re-parses the regulations from the saved EUR-Lex HTML into `data/regulations/*.json` |

## Use a real model

The app talks to a model through one interface, `LlmProvider` in [apps/api/src/llm/types.ts](apps/api/src/llm/types.ts). Providers are registered in [apps/api/src/llm/index.ts](apps/api/src/llm/index.ts).

**Any OpenAI-compatible API** is registered as `openai`: Gemini, OpenRouter, Groq, DeepSeek, Together, vLLM, LM Studio and others. Set the endpoint, key and model in `.env`; no code change is needed:

```
LLM_PROVIDER=openai
LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
LLM_API_KEY=<Gemini API key>
LLM_MODEL=gemini-3.1-flash-lite
LLM_REASONING_EFFORT=minimal
RUN_CONCURRENCY=4
```

A full check is about 277 calls and roughly 0.6M input tokens, so one run on Gemini 3.1 Flash-Lite costs around 25 cents; OpenRouter at `https://openrouter.ai/api/v1` with `deepseek/deepseek-v4.1-flash-1017` is about a tenth of that. Set `LLM_REASONING_EFFORT=minimal` on Gemini Flash-Lite: thinking tokens are billed as output. `LLM_JSON_MODE` says how the expected JSON schema is sent (`json_schema` by default; `json_object` or `none` for a provider that refuses it, with the provider falling back on its own). `LLM_MAX_TOKENS` (4096) and `LLM_TIMEOUT_MS` (120000) bound one call. The chip in the top bar names the endpoint from its host (`gemini`, `openrouter`, `local`, ...). Run `pnpm llm:check` first: it makes one tiny call, so a wrong key or model name costs one request instead of 277.

**Batch a background run.** Set `LLM_BATCH=1` to use the provider's asynchronous batch endpoint (OpenAI's Batch API, and endpoints that implement the same `/files` and `/batches` calls). Prompts a running check sends at the same time are collected for `LLM_BATCH_WINDOW_MS` (500 ms) and submitted as one batch; results are applied between waves. A single prompt is never batched, so clicking re-check on one article stays interactive. `LLM_BATCH_CONCURRENCY` (32) sets how many articles are in flight, and therefore how many prompts share a batch; without batching the run still uses `RUN_CONCURRENCY`. Polling is every `LLM_BATCH_POLL_MS` (3 s), and one batch may take up to `LLM_BATCH_TIMEOUT_MS` (24 h). Batching lowers the price where the provider charges less for batch requests; it does not reduce tokens, and the live progress in the table of contents pauses until each wave returns. If the endpoint refuses the batch API, the run logs one warning and falls back to individual calls.

**Ollama** is already registered. It has not been run yet, so expect prompt work on first contact. Install Ollama on the host (it needs the GPU, so it does not run in Docker), pull a model, then set in `.env`:

```
LLM_PROVIDER=ollama
LLM_MODEL=<name of the pulled model>
RUN_CONCURRENCY=1
```

A step can have its own model, for example a smaller one for the many decisions on functions and processes:

```
LLM_MODEL_BRANCH_CHECK=<name of a smaller model>
```

The steps are `STRUCTURE_EXTRACTION`, `ORG_EXTRACTION`, `REGULATION_FACTS`, `COMPANY_CHECK`, `UNIT_CHECK`, `BRANCH_CHECK`, `HANDOFF_SCOPE` and `NOTIFICATION`. The mock ignores these settings.

**Unit explanations in S4.** The function and process check names the unit in its prompt, so every unit gets its own answer and each function's row in the check tree explains the verdict for that unit. This costs one call per unit and article instead of sharing an answer between units with the same functions. Set `LLM_BRANCH_CHECK_UNIT_AGNOSTIC=1` to re-enable the shared, unit-agnostic prompt: the unit is left out, and units with the same functions reuse one stored answer. Scope and definition articles are decided by a rule for every function but the one that tracks regulations (and any a reviewer forced), so those rows cost no model call.

Restart the API (`docker compose up -d` or `pnpm dev`). Containers reach Ollama at `host.docker.internal:11434`; on Linux, start Ollama with `OLLAMA_HOST=0.0.0.0`.

**Another provider** (Claude, Azure OpenAI): a provider that does not speak the OpenAI chat API needs one file in `apps/api/src/llm/providers/` that implements `generate(request)`. The request carries the system prompt, the user prompt and the JSON schema of the expected answer. Register it with one line. Both vendors also offer OpenAI-compatible endpoints, in which case `LLM_PROVIDER=openai` is enough. Prompts live in `apps/api/src/llm/prompts/`, one file per step, each with a version string that is stored with every call.

## Where the content comes from

Regulation text comes from EUR-Lex. Functions, processes and SOPs are an own, invented catalogue. Spec section 7 has the details.

## Layout

```
apps/api          Express API: services (org, regulation facts, article check, tree, run, review, hand-off, export) and the model layer
apps/web          React UI: regulation library, reader, Organisation / Check / Hand-off
packages/db       Prisma schema, seed, EUR-Lex ingestion
packages/shared   zod schemas of every model answer
scripts           setup, smoke test and check (Node scripts); the smoke test's recorded baseline
data/regulations  EU AI Act and EU MDR as parsed trees
data/demo-structure  the company structure file the demo reads first (Markdown tables; source: Philips Annual Report 2025)
data/demo-docs    four illustrative internal documents (marked as such)
docs              design spec and source material
```

## Further ideas

* Users can manually attach open questions
* Full audit history with versioning
* Highlighting of relevant sections of an article
* Jump from fact to source in document
* Handle "any / all units" facts: instead of asking at company level, open question to each unit
* Graph from regulation cross-references
* Isolate company-agnostic regulation facts (e.g. nature of each article)
* Support PDF or Word upload
* Users not just views
* Send messages in-app
