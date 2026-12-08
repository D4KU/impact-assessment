# Design spec: High-Level Impact Assessment (HLIA)

**Status: current state of the repository.** Everything below describes what is built and how it works, so that it can be re-built from scratch. There is no login; a persona switcher in the top bar chooses who is acting (David = RA lead, Clara / Victor = function owners, Sanne = IGT Systems unit owner). The model provider is `mock` by default: every prompt, schema and call is real and stored, but answers come from keyword heuristics until a real model is switched on.

## 1. What the app does

Given a regulation and a company, it works out which articles concern the company, which business units, which functions and which processes, lets a person correct every step, and hands the result on: who has to look at what, and which SOPs go into the detailed SOP compliance assessment.

The assessment is a pipeline of stages:

1. **Organisation** — import the company structure and internal documents as proposals; accept, edit or reject; pick the units in scope.
2. **Company check** (once per regulation) — the model states how the company falls under the regulation, as plain facts ("is a provider through …", "is not a distributor"). A person corrects them.
3. **Article check** — for every article: does it apply to the company, to which business units, which functions are responsible, which processes are affected. Shown as a tree per article; every node can be greyed out, brought back or reverted by a person.
4. **Review** — verify articles, answer open questions routed to function owners, re-check only what changed.
5. **Hand-off** — by function with owners, by process with SOPs; project proposals for the detailed assessment; notification drafts per owner; Excel export in the customer's layout.

Scope: single tenant (Philips), one user at a time chosen in the top bar, no multi-tenancy, no audit logging, no blob storage. English only.

## 2. How to build and run it

**Stack.** pnpm workspaces + Turborepo, TypeScript strict. Web: React 19, Vite, Tailwind 4, TanStack Query, hand-written components, served by nginx in Docker. API: Express + tsx, zod validation on every model answer. Database: PostgreSQL 16 (pgvector image, vector unused), Prisma. AI: provider interface (`mock` default, `ollama` on the host, OpenAI-compatible endpoints via one adapter). Export: ExcelJS. Documents: text and Markdown uploaded into Postgres.

```
docker compose up --build -d          # postgres, api, web; then http://localhost:8088
```

Ports: UI `8088`, API `3001`, Postgres `5433` on the host. Override with `WEB_HOST_PORT`, `API_HOST_PORT`. `docker compose down -v` deletes the database.

On start the API pushes the Prisma schema (`prisma db push --accept-data-loss`) and loads the two regulations from `data/regulations/` (EU AI Act and EU MDR, parsed from EUR-Lex).

For the demo state (Philips structure, the sample documents, Diagnosis & Treatment in scope, regulation facts, all 126 AI Act articles checked):

```
docker compose exec api pnpm --filter api run demo:prepare
```

Development on the host: `pnpm setup:dev` (creates `.env`, installs, starts only Postgres in Docker, pushes schema, loads regulations, builds demo state), then `pnpm dev` — UI on `5173`, API on `3001`, hot reload.

Commands: `pnpm typecheck`, `pnpm test` (vitest), `pnpm check` (typecheck + tests + smoke), `pnpm llm:check` (one call to the configured model), `pnpm ingest` (re-parse regulations from the saved EUR-Lex HTML), `pnpm smoke` (whole pipeline on the mock against a throwaway database, compared with `scripts/smoke-baseline.json`).

## 3. Repository layout

```
apps/api         Express API: services (org, regulation facts, article check, tree, run, review,
                 hand-off, export) and the model layer
apps/web         React UI: regulation library, reader, Organisation / Check / Hand-off
packages/db      Prisma schema, seed, EUR-Lex ingestion
packages/shared  zod schemas of every model answer, helper functions, personas
scripts          setup, smoke test and check (Node scripts); smoke baseline
data/regulations EU AI Act and EU MDR as parsed JSON trees (committed); source HTML kept beside them
data/demo-structure company structure file (Markdown tables; source named in the file)
data/demo-docs   sample internal documents, each marked as illustrative
docs             this spec and source material
```

## 4. Data model (Prisma, `packages/db/prisma/schema.prisma`)

| Model | Purpose |
|---|---|
| `Regulation`, `RegNode` | Regulation and its tree (chapter, section, article, annex) with number, title, text, order |
| `OrgUnit` | Company tree: company, segment, business, unit, group, product_line; attributes as JSON; `inScope`; status proposed/confirmed; source |
| `OrgFunction` | One function inside one unit (or the group node): key (`rd`, `ra`, `quality`, …), name, owner, source |
| `Process`, `Sop` | Company-wide process catalogue with owning function key; SOP index per process |
| `Fact` | One statement about the company with ID, source and status. `regulationId` null = general fact; set = how the company falls under that regulation, given only to checks of that regulation |
| `Document` | Uploaded file and extracted text |
| `ScopeCheck` | Once per regulation: open questions, provider, model, who and when (the statements themselves are `Fact` rows with a `regulationId`) |
| `Run` | Regulation, mode (`all` / `stale`), status (`running` \| `paused` \| `done` \| `failed`), totals, provider, model, `startedBy`, times |
| `NodeVerdict` | One row per article, run and tree node: key `company` \| `u:<unitId>` \| `f:<functionId>` \| `p:<functionId>:<processId>`; model verdict (`aiState`, `aiBy`, `aiReason`, `citedFactIds`, `confidence`, `extra`) and human decision side by side (`humanState`, `humanBy`, `humanAt`, `humanComment`); effective state is the human one if set; `stale` flag |
| `ArticleReview` | Verification of one article's whole tree: reviewer, time |
| `LlmCall` | Trace of every model call: task, provider, model, prompt version, input/output, duration, `inputHash` for answer reuse |
| `Handoff` | Snapshot of the exported hand-off |

## 5. User experience

### Layout
One persistent split: regulation on the left (library, table of contents with status letters and roll-up counters, reader), company and assessment on the right in three tabs — Organisation, Check, Hand-off. Article text is read-only and can be collapsed from the table-of-contents header. Minimum width 1280 px; no mobile layout.

The table-of-contents letter treats ? as stronger than A: an article with a `needs_info` row anywhere below an applying company shows ?, not A. A means at least one unit applies and nothing is waiting for information. An unchecked branch alone does not override A.

### Tab ① — Organisation
1. Empty state: one field, "Which company?". The user types "Philips".
2. The app reads the public-research snapshot (`data/demo-structure/00-company-structure.md`) and the model extracts the tree (company, segments, businesses, units with aliases and product lines, company facts). Every node carries its source. Nodes arrive as proposals.
3. The user drops internal documents (`data/demo-docs/`); the model extracts product lines, functions with owners, processes, SOPs and facts as proposals, each with the quoted passage.
4. The user accepts, edits or rejects each proposal, and can add or rename nodes by hand. Nothing proposed is used by the assessment until accepted.
5. The user picks the units to assess (demo scope: Diagnosis & Treatment's six units plus group functions) and continues to the check. Nothing is locked; the check reads the organisation as it stands.

Company facts live on the company node, and below them one group per regulation ("Under the EU AI Act") with the sentences that say how the company falls under that regulation. All editable inline.

### Tab ② — Check
Above the tree, one line: "Rests on N facts about <company> under the <regulation> »", jumping to the matching group in the Organisation tab. Before the first run those sentences are shown once, read-only.

The tree for one article has four layers: company, business units (in scope, plus "Group functions"), functions, processes. Each row shows a dot, the name and one line of reason; clicking opens the cited facts, confidence, addressee and the model's earlier verdict. Only rows a person changed carry a mark. The first row states the answer in words ("Applies to Royal Philips") with its full reason.

**Layer table.**

| Layer | Question | Decided from | By |
|---|---|---|---|
| 0 Company | Does this article concern the company at all? | Whom the article addresses, against the regulation facts | Model |
| 1 Business unit | Which units does it concern? | The regulation facts, then the article against each unit's products and facts | Model |
| 2 Function | Which functions have to act, which is lead? | The article against the unit's function list | Model |
| 3 Process | Which processes under each responsible function are affected? | The article against that function's processes; SOPs follow from the catalogue | Model |

When the company layer excludes an article, nothing below it is assessed and the article costs one short call.

**What a person can do on any node.** Exclude (subtree greys with it, children's own verdicts kept), Include ("Check this branch" runs the model for that subtree only; children may also be set by hand), revert to the model's verdict, add a comment (who and when are recorded), verify the whole article. The assessment lead may verify any article; a function owner may verify an article their function leads on. Deciding against the model requires a short reason; agreeing and reverting need none.

**Around the tree.** Run bar: scope, model, "Run check" with progress, pause and resume; a run survives an API restart. Table view toggle: one row per article and unit with verdict, lead function, processes, confidence, status. Review queue order: needs info first, then low confidence, then document order. Keyboard: `J`/`K` next/previous article, arrow keys in the tree, `G` grey out or bring back, `R` revert, `V` verify. Bulk verify for a chapter where the company is greyed for every article. Changing a fact marks the verdicts that can rest on it stale; "Re-run stale" re-checks only those branches. A re-run never overwrites a human decision; it stores the new model verdict beside it and shows the difference.

### Tab ③ — Hand-off
Grouped by function: owner, articles with verdict and rationale, processes, SOPs, open items. Grouped by process: the articles that affect it and the SOPs under it. "Review and notify" previews one message per function owner to copy into one's own mail (the app sends nothing). Excel export (see section 9). One project proposal per affected process for the detailed SOP assessment (JSON, section 9.3).

### Function-owner and unit-owner view
Switching the persona to Clara Fischer, Victor Maas or Sanne de Vries shows only that person's tasks: the articles routed to their function (for Sanne, to any function of IGT Systems), their rows in the tree, the questions addressed to them, their part of the hand-off. They may decide on their own rows, answer their own questions, and verify an article their function leads on; they cannot change the organisation, start a run, or export. Access rules live in `apps/api/src/services/access.ts`; a real login only has to say who is acting.

### Visual design
Tokens from the brand extraction; Inter UI text, Roboto Mono labels. Text `#240032`, canvas `#FFFFFF`, panels `#F3F1F5` / `#EDECF0`, hairline `#D3CCD6`, accent `#C4A3FE` (lavender), primary button `#240032` with white text, hover `#FF75FF`. Radius 6 px controls, 10 px panels; no pills, no shadows; depth by tone. Five status colours always paired with a letter so colour is never the only signal: Applicable (A), Not applicable (NA), Needs info (?), Not assessed (–), Verified (✓).

## 6. AI design

### Steps

| Step | Task name | Input | Output | Calls |
|---|---|---|---|---|
| S0 | `structure_extraction` | Document text | Proposed company tree (company, segments, businesses, units, product lines, company facts) with source | One per document chunk |
| S0 | `org_extraction` | Document text, known units | Proposed product lines, functions with owners, processes, SOPs, facts, each with a quoted passage | One per document chunk |
| S1 | `regulation_facts` | Scope and definition articles, general company facts, statements already set | Facts on how the company falls under the regulation (each with article and fact IDs it rests on), open questions | One per regulation |
| S2 | `company_check` | One article, the regulation facts, company-level facts | Addressee, nature, state (applies / does_not_apply / needs_info), reason, cited facts, confidence, where it lands, open questions | One per article |
| S3 | `unit_check` | One article that applies to the company, candidate units with facts | Per unit: state, reason, cited facts, confidence, open questions | One per article reaching this layer |
| S4 | `branch_check` | One article and one applying unit, with its functions and processes; the unit is named by default | Per function: state, lead, reason, confidence; per responsible function: affected processes with reasons. A gap in the process catalogue is stated in the reason, not asked as an open question | One per article and unit; with `LLM_BRANCH_CHECK_UNIT_AGNOSTIC=1`, one per article and set of functions, shared by units with the same functions |
| S5 | `handoff_scope` | Verified articles per process | Process scope paragraph for the detailed assessment | One per process |
| S6 | `notification` | Hand-off entries per owner | Message draft (subject, body) | One per owner |

S1–S4 are the core; S0, S5, S6 are convenience steps with a non-AI fallback (manual entry, template text).

### Output schemas (zod, `packages/shared/src/index.ts`)

```ts
RegulationFacts = {
  facts: [{ statement: string, articleRef: string, basedOnFactIds: string[] }],
  openQuestions: [{ question: string, topic: string | null, askFunction: string | null }]
}

CompanyCheck = {
  addressee: string,
  nature: "obligation" | "scope_or_definition" | "procedure_of_others" | "final_provision",
  state: "applies" | "does_not_apply" | "needs_info",
  reason: string,              // 1 to 3 sentences
  citedFactIds: string[],
  confidence: "low" | "medium" | "high",
  landsIn: Array<"business_units" | "group_functions">,
  openQuestions: [{ question, topic, askFunction }]
}

UnitCheck = { units: [{ unitId, state, reason, citedFactIds: string[], confidence, openQuestions }] }

BranchCheck = {
  functions: [{
    functionId, state: "responsible" | "not_responsible" | "needs_info", lead: boolean,
    reason: string, confidence, processes: [{ processId, reason }]
  }],
  openQuestions: [{ question, topic, askFunction }]
}
```

Handoff scope and notification are free text validated by `HandoffScope` (`processScope`) and `NotificationDraft` (`subject`, `body`).

### Grounding rules
1. The model sees only what its layer needs: article text plus regulation/company facts (company and unit layer), unit facts (unit layer), or the function list and process catalogue (function and process layers). No web access, no cross-customer retrieval.
2. Functions and processes are closed lists passed as JSON-schema enums; free text is impossible.
3. Every cited fact ID is checked against the profile; an unknown ID fails validation.
4. If the facts do not settle the verdict, return `needs_info` with a question; never assume. S4 is given no facts: it decides every function and states a catalogue gap in the reason.
5. Output is validated with zod. One retry with the validation error appended; after that the article is marked "failed" and stays in the queue for manual assessment.
6. Temperature 0 and a fixed seed, so a re-run with unchanged inputs gives the same draft.
7. Every call is stored: model name and digest, prompt version, input hash, output, duration.

### Needs-info loop
A question can be raised at the company and unit layers. At the company layer it is an unsettled category ("does any unit act as importer?"). A gap in the process catalogue is not a question: no company fact could answer it, so S4 states it in the function's reason with low confidence, as a gap to raise with the function owner (D30). An answer to a company or unit question becomes a proposed company fact; affected articles turn stale; "Re-run stale" re-checks only them.

### Granularity and reuse
- Unit of assessment: the article or annex (126 for the EU AI Act; chapters and sections are UI roll-ups, not AI verdicts).
- One tree per article. S3 fills all candidate units of an article in one call; S4 fills functions and processes for one unit in one call. "Check this branch" is S4 for one unit or one function; when the facts have left the article's unit rows stale, it first asks S3 for those units in the same action, so the stale mark settles with the branch instead of waiting for a whole-article re-check.
- S4 names the unit by default, so every unit gets its own answer and each function's row in the check tree explains the verdict for that unit. `LLM_BRANCH_CHECK_UNIT_AGNOSTIC=1` restores the former behaviour: the unit is left out, so units with the same functions and processes get one answer stored under its input hash (prompt version + model + full prompt) and reused on every re-check. In either mode the answer is asked again only when the prompt version or the model changes, and a reviewer's override stays part of the input. A scope or definition article is decided by a rule for every function but the one that tracks regulations (and any a reviewer forced): the rest get one fixed sentence and cost no model call.
- Prompts are ordered for provider prefix caching: the block that repeats between calls comes first (the regulation and company, then the regulation facts and the unit or function catalogue), the article last. S2 is asked once per article and sends the same regulation and facts prefix each time; S3 sends the same `<unit>` blocks for every article that lands the same way; S4 sends the same unit and function catalogue for every article of that unit (and, with the flag, the same function catalogue for every unit of a kind). S1, S0, S5 and S6 run once per regulation, document, process or owner, so reordering them would buy almost nothing.

### Provider and model
One interface, `LlmProvider { name, model, modelFor(task), generate(request) }`, in `apps/api/src/llm/types.ts`. Providers: `mock` (default), `ollama` (chat endpoint with JSON schema as output format, at `http://host.docker.internal:11434`), `openai` (any OpenAI-compatible endpoint: Gemini, OpenRouter, Groq, DeepSeek, vLLM, …). Add a provider: one file in `apps/api/src/llm/providers/` plus one registration line.

Configuration (`.env` / compose environment): `LLM_PROVIDER`, `LLM_MODEL`, per-step overrides `LLM_MODEL_<TASK>` (`COMPANY_CHECK`, `UNIT_CHECK`, `BRANCH_CHECK`, `REGULATION_FACTS`, `STRUCTURE_EXTRACTION`, `ORG_EXTRACTION`, `HANDOFF_SCOPE`, `NOTIFICATION`), `LLM_BRANCH_CHECK_UNIT_AGNOSTIC` (off; 1 restores the shared S4 prompt), `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_JSON_MODE` (`json_schema` default), `LLM_MAX_TOKENS` (4096), `LLM_TIMEOUT_MS` (120000), `LLM_REASONING_EFFORT`, `LLM_BATCH` (off), `LLM_BATCH_CONCURRENCY` (32), `LLM_BATCH_WINDOW_MS` (500), `LLM_BATCH_POLL_MS` (3000), `LLM_BATCH_TIMEOUT_MS` (86400000), `OLLAMA_NUM_CTX` (16384), `RUN_CONCURRENCY` (2; 1 for a local model on one GPU). Run `pnpm llm:check` before a full run.

### Token-reduction options
Option 1 (decide functions and processes once per article, not per unit) is the unit-agnostic S4, kept behind `LLM_BRANCH_CHECK_UNIT_AGNOSTIC=1`; by default S4 names the unit so each function carries its own explanation. Options 2 (store every answer under its input hash) and 3 (order prompts for provider prefix caching: S2/S3/S4 put the repeated block first and the article last) are built (see Granularity above). Option 8 (hosted-provider batching) is built as an opt-in: `LLM_BATCH=1` collects the prompts a background run sends at the same time and uses an OpenAI-compatible `/files` + `/batches` endpoint, falling back to individual calls when the endpoint refuses it. A single queued prompt is never batched, so the UI actions stay interactive. Options 4–7 are not built: do not re-send the article to S3/S4; read each article once per regulation; list only responsible functions in S4 answers; send each step only the facts it can use. They remain available if token cost becomes an issue.

### Observability
Every model call is stored in `LlmCall` and reachable from every tree node under "How was this decided?" (prompt version, facts supplied, raw output, duration).

## 7. Taxonomy of functions and processes

**Vocabulary.** Independent taxonomy: functions and processes are invented (marked as such in the documents), following what a device manufacturer needs under ISO 13485, ISO 14971, IEC 62304 and the MDR, plus group processes the AI regulation touches. Functions and processes are judged by a person in review.

## 8. Output and hand-off to the Detailed SOP Compliance Assessment

Three forms of the same verified data.

**Hand-off view (in the app).** Per function: owner, articles with verdict and rationale, processes, SOPs, open items. Per process: the articles that affect it and the SOPs under it.

**Excel export.** Sheet 1 reproduces the customer's layout: the same seven columns and the same chapter and section grouping rows. Sheet 2 adds what the manual file lacks: confidence, cited facts, open questions and answers, reviewer, verification date, model and prompt version.

**Detailed SOP Assessment projects.** One JSON proposal per affected process:

```json
{
  "name": "EU AI Act · 16.2.20 Manage Post Market Surveillance",
  "type": "SOP Compliance",
  "regulatoryDocument": { "celex": "32024R1689", "articles": ["72", "73"] },
  "sopDocuments": ["SOP-PMS-001", "SOP-PMS-004"],
  "processType": "Post-market surveillance",
  "processDescription": "…from the process catalogue…",
  "processScope": "…generated (S5), editable…",
  "owner": { "function": "Post Market Surveillance", "person": "…" },
  "source": { "hliaRunId": "…", "startedBy": "David", "startedAt": "…" }
}
```

The detailed assessment then starts with the applicable articles preselected and the right SOPs attached; "not applicable" verdicts with their rationale are already there for the excluded articles. The import format of the detailed assessment is unknown, so this is a JSON file and a screen, not an integration.

**Notifications.** The app drafts one message per function owner (what was assessed, which articles concern them, what to do: confirm responsibility, answer questions, send process documentation, plus a link into the app) and offers it for copying.

## 9. Workflow (`services/run.ts`)

`startRun(regulationId, mode, by)` requires S1 to have run for the regulation and records who started it (starting the run is the sign-off on the facts it rests on). Each article is a sequence: S2; if the company applies, S3; then S4 for each unit that applies. Each step writes its node verdicts. The run row counts finished articles, so a pause, a crash or a laptop sleep resumes at the next unchecked article; runs still marked running are picked up when the API starts. Mode `stale` re-checks only articles whose facts changed. `RUN_CONCURRENCY` sets how many articles are checked at once. With `LLM_BATCH` on, the prompts those articles send at the same time go to the provider as one batch and progress moves in waves rather than one call at a time. The UI polls the run once a second while active.

## 10. Regulation ingestion (`scripts/ingest`)

Downloads the consolidated text from EUR-Lex once, parses it into the tree (chapter, section, article, annex), and writes `data/regulations/eu-ai-act.json` (and `eu-mdr.json`), which are committed. The app never fetches at run time. If EUR-Lex blocks automated download, the HTML is saved by hand and parsed from disk.

## 11. Assumptions

| # | Assumption |
|---|---|
| A1 | BU-X is the Diagnosis & Treatment segment: six business units selling medical devices in the EU under the Philips name |
| A2 | Product lines, device classes, AI functions, owners, processes and SOP index are illustrative; only structure down to business unit and public product-line names are real |
| A3 | Philips has a numbered, company-wide process framework with SOPs mapped to its processes |
| A4 | One responsible person per function per unit is enough to address tasks and notifications |
| A5 | Functions sit at unit level and serve all product lines of the unit |
| A6 | The "who to ask" column reflects a typical medtech organisation |
| A7 | The EU AI Act text is assessed as published (Regulation (EU) 2024/1689); later amendments not considered |
| A8 | The detailed SOP assessment can take a project definition of the shape in section 8; the exact import format is unknown |
| A9 | Authentication, SSO, multi-tenancy, audit-grade logging and blob storage are out of scope |
| A11 | English is the working language of the app and of the regulation text |
| A12 | Demo scope: the six Diagnosis & Treatment units plus group functions; one unit has no AI function in its illustrative facts, another lacks its device class, so the tree has something to grey out and something to ask |
| A13 | For these two regulations applicability is decided mostly by regulatory role; the role is a fact, and where an article has no addressee the `nature` field carries the difference |
| A14 | Philips has group-level functions (Legal, People, IT, Patient Safety & Quality) owning company-wide duties; their names are public, their processes here are illustrative |

## 12. Risks

| # | Risk | Mitigation |
|---|---|---|
| K1 | A local model is too slow or too weak for legal text | Measured budget; saved run for the demo; adapter allows a hosted model |
| K2 | Memory pressure on the demo laptop (model, Docker, browser) | Smaller model option; Docker memory limit; test on the actual demo machine |
| K3 | Structured output drifts or fails validation | Schema-constrained output, one retry, visible "failed" state with manual assessment |
| K4 | EUR-Lex parsing edge cases | Plain text per article; annexes as whole units; spot-check |
| K6 | The organigram extraction looks impressive but adds facts nobody validated | Proposed and confirmed states; only confirmed facts reach the assessment |
