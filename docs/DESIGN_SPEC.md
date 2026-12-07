# Design spec: High-Level Impact Assessment (HLIA)

REMATIQ onsite challenge. Status: v0.4, 5 December 2026. The system is built and runs end to end with a mock model provider.

Sections 1 to 17 were written before the code, on purpose. They record what I understood, what I decided and why, what I assumed, and what I left out. Section 0 was added after the build: it lists your answers to my open questions, what was built, what differs from the plan, and what is not done. Section 0.5 was added after you reviewed the running app and asked for a simpler one: it replaces the role profile by plain facts and removes parts of the Check tab. Section 0.6 followed a second round of the same kind: the regulation facts moved into the Organisation tab and the profile lock was removed. Where section 0 and a later section disagree, section 0 is right; within section 0 the later subsection is right. Passages that 0.5 replaces are marked "Changed in 0.5" where they stand.

---

## 0. Status after the first build

### 0.1 Your answers and what they changed

| Question | Your answer | Effect |
|---|---|---|
| Which machine runs the demo? | A Windows machine, and it must run on this Mac too | Everything runs in Docker (`docker compose up --build`), no shell scripts, line endings fixed in `.gitattributes`. Tested on this Mac only; Windows is untested (0.4) |
| May I pull a model? | No. Mock first | The default provider is `mock`. The Ollama provider is written and registered, and has never been run (0.4) |
| Which unit plays BU-X? | Diagnosis & Treatment | "BU-X" in this document now means the Diagnosis & Treatment segment. Its six business units are in scope, plus the group functions. Where later sections say "BU-X (Computed Tomography)", read one of these six units |
| Function and process vocabulary: option A or B? | Neither label set from the Excel. The Excel is not based on Philips. Find what makes sense | Option A, an independent taxonomy (0.3, D23). Only applicability can be compared with the Excel |
| Regulation library | Only the regulations the Excel names | EU AI Act (2024/1689) and EU MDR (2017/745), both ingested from EUR-Lex. The Battery Regulation and the "new regulation" teaser are dropped |
| Public repository? | No | Nothing changes in the code. The Excel stays in `eval/reference/` and out of every container regardless |

You also clarified "mock-up": the whole system with every prompt built in, and only the model and its results mocked.

### 0.2 What is built

| Part | State |
|---|---|
| Regulation library | EU AI Act (113 articles, 13 annexes) and EU MDR (123 articles, 17 annexes), parsed from EUR-Lex into chapter, section, article, annex |
| Organisation tab | Starts with a company structure file (a Markdown file with tables: company, segments, businesses, business units with aliases and product lines, company facts; the demo links one, source named "Philips Annual Report 2025"), read by step S0 and arriving as proposals; the four sample documents can then be read by step S0 into proposals with quoted passages; accept, edit, reject, accept all (a proposal can be corrected before it is accepted; rejecting a node of the structure removes everything below it); scope by segment, business or unit; company facts with ids, and below them the facts about each regulation (0.6); no lock: the check reads the organisation as it stands (0.6) |
| How the company falls under the regulation (S1) | The model reads the scope and definition articles and writes the answer as facts tagged with the regulation: in scope or not, the categories the company falls into (for example provider, through which units) and those it does not. A person edits, removes or adds such a fact like any other. No role profile, no separate confirmation (0.5) |
| Article check (S2 to S4) | Company, then business units, then functions and processes; each model step reads the regulation facts. Runs over all 126 articles in the background with pause, resume and resume after a restart |
| Check tree | One tree per article. Grey out, bring back, revert to the model's verdict, check the branch below a node that was brought back, verify the article. Human decisions survive every re-check. A row shows a dot, the name and one line of reason; the cited facts, the confidence and the model's earlier verdict open on click |
| Open questions | Collected across articles; an answer becomes a company fact; affected verdicts are marked stale and can be re-checked on their own |
| Hand-off | By function with owners and lead marks; by process with SOPs; a project proposal for the Detailed SOP Compliance Assessment (S5); a notification draft per function owner (S6) to copy into one's own mail (no outbox, D51); Excel export in the customer's seven-column layout plus detail, questions, facts and run sheets |
| Model layer | Eight versioned prompts, one zod schema each, one retry on schema failure, every call stored and visible in the app (prompt, answer, duration) |
| Excel isolation | Reference file only in `eval/reference/`; `.dockerignore` keeps it out of the build context (checked inside the running container); `pnpm eval:leakcheck` passes; `pnpm eval` compares applicability and prints totals only |
| Docker | `postgres`, `api`, `web` (nginx). Built and started on this Mac; demo preparation run inside the container |

### 0.3 Decisions taken while building

| # | Decision | Instead of | Why |
|---|---|---|---|
| D22 | Mock provider behind the same interface as a model: it receives the real prompt and must return the same schema | Hard-coded results | The whole pipeline (prompts, validation, storage, tree, review) is exercised now. Switching to a model is one environment variable, and nothing else changes |
| D23 | Independent taxonomy: five functions per business unit, seven group functions, 33 processes with own codes (PD, RA, QM, CL, PM, LG, PV, AI, PE, IT, PR, PS), 35 SOPs | The Excel's function and process labels | Your instruction. The catalogue follows what a device manufacturer needs under ISO 13485, ISO 14971, IEC 62304 and the MDR, plus the group processes an AI regulation touches. It is invented and marked as such in the documents |
| D24 | Company structure from a file the lead loads first, read by its own step (`structure_extraction`); the demo links a Philips file built from public information. Changed after 0.6: it was a prepared JSON snapshot behind a company-name search | A model reading web pages live; the snapshot behind a search box | No model yet; and a live search in front of the customer is a risk for little gain. A file the person chooses is the explicit act, and everything it states arrives as a proposal like what documents add, so nothing in the structure or its facts is used before a person accepts it and none appears before a file has been imported. Where the file came from (web or upload) is not recorded, only the source it names |
| D25 | In-process run engine with per-article state in Postgres | DBOS | The fallback named in 10.5. It gives pause, resume and restart recovery in about a hundred lines. DBOS would replace `services/run.ts` and nothing else |
| D26 | Indented tree with scope checkboxes for the organisation | Boxes-and-lines organigram (React Flow) | 60 nodes with proposals, counts and scope controls read better as a tree. Left out, not ruled out |
| D27 | Components written by hand in the shadcn manner | Installing shadcn/ui | Eight small components; no generator step that could fail on the demo machine |
| D28 | An article counts as applicable as soon as one unit is concerned. An open question on another unit is shown as a dot, not as the article's status | "Needs info" whenever any node is open | One unit with a missing fact turned 46 articles to "?" and hid the 26 that were clear |
| D29 | A re-check that changes any verdict withdraws the article's verification | Keeping it | A verification covers what the person saw |
| D30 | Gaps in the process catalogue are stated in the reason of the function node | Raising them as open questions | A question should be answerable with a company fact. A missing process is fixed in the catalogue |
| D31 | The UI's default port is 8088 | 8080 | 8080 was already taken on this machine |
| D32 | The article text is shown on every tab and can be collapsed from the table-of-contents header | Three fixed columns | The layout does not jump when switching tabs; with the reader collapsed the organisation gets the whole width |

### 0.4 Not done, not verified

- **No model has run.** Every verdict in the app comes from keyword heuristics in `apps/api/src/llm/providers/mock.ts`. They are good enough to show the workflow and wrong often enough to make the review step necessary. Against the reference Excel the mock agrees on applicability in 49 of 64 comparable rows (76.6 %); the reference assesses a different company, so this is a baseline for a model to beat, not an accuracy figure.
- **The Ollama provider is untested.** It is written against Ollama's chat endpoint with a JSON schema as output format. The prompts have never been read by a model, so expect a round of prompt work (section 7) when one is connected. The timing budget in 7.7 is still an estimate.
- **Windows is untested.** Nothing in the setup is specific to macOS, but it has only run here.
- **Not built:** a login (the user is chosen in the top bar; since D52 that choice decides what is shown and allowed); the task list and document upload of the function-owner view (5.6); PDF and XLSX upload (text and Markdown only); any sending of messages (the outbox was removed, D51); the regulation watch; the detailed evaluation of functions and processes (not comparable, see D23); Langfuse; automated tests.
- **The sample documents are invented.** Product-line names are public. Device classes, AI functions, owners, processes and SOPs are illustrative and say so at the top of each file.

### 0.5 Simplification after the first review

You found the app "very nice, but maybe a bit bloated" and proposed two cuts. I added three. All five are built.

**Your idea 1: is the management of roles necessary?** My first answer was "keep the roles, hide the management". You pushed further: a role structure is fitted to these two regulations, and a fact that says "Philips is a provider, deployer and importer" should be enough. You were right, for two reasons.

- Other regulations do not sort companies by role. They use size thresholds, sectors or kinds of activity. A role catalogue would sit empty there; a fact covers every case.
- What I wanted to protect was consistency: the role decided once, not re-derived from raw facts for each of 126 articles. A stated fact gives exactly that. The structure around it (catalogue, held / not held, units per role, overrides, confirmation) added nothing the sentence does not carry.

**Your idea 2: is "one article" not enough?** Yes. The whole-regulation view was the same data pivoted by unit, and that pivot already exists twice: the letters in the table of contents (by article) and the Hand-off tab (by function and by process).

| | Before | Now |
|---|---|---|
| What the company is under a regulation | `CompanyCheck` row with role catalogue, role matches, scope criteria, human overrides, verified-by | Rows of `Fact` with a `regulationId`. Five for the EU AI Act in the demo: in scope; provider through five units; deployer at company level; not an authorised representative; not a distributor |
| Correcting it | "Set as held / not held", unit toggles per role, "Set as not in scope", "Confirm roles" | Edit, remove or add a sentence |
| Unit layer | Code rule: units that hold none of the addressed roles are greyed without a model call | The model (S3) reads the regulation facts and decides. The only rule left follows from the company-level verdict itself (group level or business units) |
| Gate before the article run | A person verifies the company check | None. Starting the run is the sign-off; the run records who started it |
| Check tab, above the tree | Company panel, run block with three buttons and two paragraphs, view switch with three entries, two "facts changed" notices, article header | One line that points to the regulation facts (0.6), one row with the view switch and the run status, article header |
| Whole-regulation view | Third entry of the view switch | Removed |
| Top bar | Six-stage stepper with counters | Removed. The three tabs are the stages; the footer of the table of contents is the one counter |
| Tree rows | State word per layer (applies / responsible / affected), "AI · medium" chip, fact chips, addressed-role chips on every row | Dot, name, one line of reason. Click for facts, confidence, addressee and the model's earlier verdict. Only rows a person changed carry a mark |

| # | Decision | Instead of | Why |
|---|---|---|---|
| D33 | What the company is under a regulation is a set of facts tagged with that regulation | A role profile per regulation (D18 part A) | Works for regulations without roles; one concept less in the data model and on the screen; corrected the way every fact is corrected |
| D34 | The unit layer is decided by the model from those facts | A code rule on roles (D19) | Without a role structure there is nothing for code to compare. The verdict cites the fact it rests on, so a wrong reading is visible on the row |
| D35 | Starting the run signs off the facts it rests on; `Run.startedBy` records who | A separate verified state (D21) | One click less and no extra state. The sentences are shown in the Check tab until the first run has started, so they are read before it |
| D36 | No whole-regulation view | Second view of the same tree | The pivot is in the table of contents and in the Hand-off tab |
| D37 | No stepper; one status row; rare actions ("Check all again", bulk-verify) behind a menu | Six stages with counters, a run block | The counters appeared three times. A notice that facts changed appears once, on the button that fixes it |
| D38 | A tree row shows only what is needed to scan it | Everything on every row | 30 rows with four chips each could not be scanned. Provenance is one click away and still complete |
| D39 | Facts a person wrote or corrected survive a new derivation; a statement that comes out the same keeps its id | Replace all regulation facts on every derivation | A correction must not be overwritten by the step it corrected; verdicts that cite an unchanged fact stay valid and are not marked for a re-check |
| D40 | An answer to an open question is given to the model together with its question | The answer text alone | In the first review a question was answered with "no". On its own that fact says nothing |

**What this costs.**

- The comparison "article addresses importers, importer not held" is no longer done by code. The model reads the fact. With a small local model this is the step I expect to need prompt work first; the regulation facts are listed before all other facts in the prompt for that reason.
- No structured role list for the export or a header line. The facts sheet of the Excel export carries the sentences.
- No per-unit roll-up ("Diagnostic X-ray is reached by no article"). It can be read from the Hand-off tab, less directly.
- No explicit sign-off of the role decision. Who started the run is recorded instead.

**Checked after the change.** With the mock, every node verdict of the EU AI Act run is the same as before, apart from one unit whose open question had been answered in the old database. Agreement with the reference Excel is unchanged (49 of 64). The leak check passes. Tested in the browser: derive the facts, add "Royal Philips is also an importer" by hand (Article 23 then applies), correct it to "is not an importer" (126 articles marked, re-checked, Article 23 no longer applies and cites the corrected fact), answer the importer question with "no" and derive again.

### 0.6 Second simplification: one place for facts, no lock

Three more points from you after 0.5. One was a name for the view "One article"; the view switch it sat in has since gone (D46), so the name is no longer needed. The other two removed a panel and a concept. Three smaller cuts followed (D46 to D48).

**"Don't show the facts a second time in the Check tab."** They were not shown twice: the Check tab listed the sentences about the regulation ("is a provider through …"), the Organisation tab the general company facts. But two fact lists in two tabs read as a duplicate, and after 0.5 there was no reason left for the split, because both are facts and are corrected the same way.

**"What would I lose without the lock?"** I looked at what the lock did in the code, and it was a gate and a label. It froze nothing: units, facts and functions could be edited after locking, and the version number did not change when they were. So "which state of the organisation did this run read?" was only answered in name.

| | Before | Now |
|---|---|---|
| Where the regulation facts are shown and corrected | Check tab, in a collapsible panel | Organisation tab, on the company, in a group of their own per regulation ("Under the EU AI Act") below the general facts |
| Check tab, above the tree | Panel with the facts, an add field, "Derive again", a "company facts changed" notice | One line: "Rests on 5 facts about Royal Philips under the EU AI Act ›". It jumps to the group. Before the first run the sentences are shown once, read-only |
| Bringing the regulation facts up to date | A person clicks "Derive again" when the notice appears | The run does it: if company facts changed, or a person changed one of the sentences, the run reads the scope and definition articles again before it checks articles |
| Before the first check | "Lock profile" creates a profile version; Check and Hand-off are blocked without one | "Continue to Check". The check refuses only if proposals from documents are unread or no business unit is in scope |
| On the run and in the export | Profile version number | Who started the run and when |

| # | Decision | Instead of | Why |
|---|---|---|---|
| D41 | Regulation facts are shown and edited in the Organisation tab only, in a separate group per regulation | A facts panel in the Check tab | One place for everything a verdict can cite. The group is separate because these sentences are conclusions about a regulation, and the facts above them are observations about the company |
| D42 | Before the first run the Check tab shows the sentences once, read-only; afterwards one line points to them | Hiding them completely | One wrong sentence turns dozens of verdicts, and a run with a real model takes long. This is the one moment where reading them in place pays |
| D43 | The run derives the regulation facts again when what they rest on has changed | "Derive again" button and an "outdated" notice | A person cannot forget it, and two controls go. The re-check button also appears when only the facts changed and no article is marked yet; if the sentences come out the same, nothing is re-checked. What a person wrote or corrected is kept (D39), also against a contradicting derivation |
| D44 | No profile lock and no profile version. A check reads the organisation as it stands; a changed fact marks the verdicts that rest on it | A lock step with a version number | The lock did not freeze anything, so the number promised a traceability the system did not have. The two things it did enforce are now conditions of the check itself |
| D45 | (Overtaken by D46.) The view is called "Impact tree" | "One article" | It names what is shown; the article is already named in the header below it |
| D46 | Unanswered questions are shown in the Check tab, above the run status; no tab of their own | A separate Questions tab with the number of open ones on it | Once an answer is a company fact it is visible in the Organisation tab, so the separate tab repeated what the Check tab already raises. Inline, the questions are where the person is about to start the run; the tab and its count are gone |
| D47 | In the company structure the checkbox alone says that a unit is in scope | Checkbox plus an "in scope" label on the same row | Both said the same |
| D48 | No "Continue to Check" button in the Organisation tab | A button that did what the tab bar does | One way to get there is enough. If the organisation is not ready, the Check tab says why |
| D49 | The first row of the tree is the answer for the article in words ("Applies to Royal Philips", "Does not apply to Royal Philips"), with the full reason, the facts it cites and one line on where it lands (units, functions, processes) | A dot and one truncated line of reason, like every other row (D38) | You wanted to see whether an article is applicable and why, and the quiet rows of 0.5 had made that the hardest thing to read. Quiet is right for the thirty rows below; the answer itself must be said |
| D50 | A re-check of one article reports what it did: when it ran, and whether the verdict or a reason changed | No feedback | You reported the button as dead. It ran each time; with unchanged facts the result is the same, so nothing on the screen moved |
| D51 | No outbox. The message to a function owner is drafted and copied; the app sends nothing and does not mark a function as "notified" | A mocked send into an outbox table, an Outbox view and a "notified" mark | You judged it out of scope, and it was a mock of something the assessment does not need: the result of the hand-off is who has to look at what, and the draft says that. What is lost is a record of who was informed; in a product that belongs to the mail or ticket system the message goes through |
| D52 | Two roles, enforced on the server. The lead sees and does everything. A function owner sees only what concerns the functions that name them as owner: those articles, their unit and function in the tree, the questions addressed to that function, their part of the hand-off. They may decide on their own rows and answer their own questions; they cannot change the organisation, run or verify the check, or export | Every user sees and may do everything; the name only signs actions | You asked for it, and it is how the work is divided: the lead owns the assessment, an R&D lead confirms or declines what lands on R&D. Ownership is read from the organisation data (the owner named for a function), so there is no separate rights table to keep. It is not security: without a login anyone can pick any user. The rules sit in one server module (`services/access.ts`), so a real login only has to say who is acting |
| D53 | A decision against the model's verdict needs a short reason, also where the model has not judged the row. Agreeing with the model and reverting need none. The server refuses without it | "Grey out" and "Bring back" took effect on click | Your point. An override without a reason cannot be reviewed later, and it is the one place where the assessment departs from a traceable verdict. The reason is shown on the row and goes into the export |
| D54 | Each step can have its own model: `LLM_MODEL_<STEP>` overrides `LLM_MODEL` for that step. Every stored call, the run and the eval report name the model that answered | One model for all seven steps | Your question whether a small, fast model could take the simple decisions. My answer is "for some steps, and only measured": the company check is the gate (a wrong "does not apply" hides everything below it), the decision on functions and processes is 59 % of the calls and its errors are local and reviewed by the function owner. The setting makes that a comparison instead of an opinion: run the check with a small model on one step, run the eval, compare the two reports. The options to lower token use that I did not build are in section 7.9 |
| D55 | S4 is asked once per article and set of functions, not once per unit (option 1 of section 7.9). The prompt no longer names the unit; functions carry an id that is the same in every unit; the answer is stored under a hash of provider, model, prompt version and prompt, and given again when the same input comes back. A reviewer's override is part of the input, so that unit gets its own answer | One S4 call per article and applying unit | You chose it from the list in 7.9. Measured on a full run in a fresh copy: 449 calls became 276 (S4: 263 to 90), S4 input fell from about 608,000 to 202,000 tokens and output from 77,000 to 29,000, and all 3,890 verdicts came out identical. A second full run asks S4 nothing. What it costs: the reason on a function row cannot name the unit any more, and a stored answer is only asked again when the prompt version or the model changes. Reuse is a switch per step (`reuse` on the prompt); it is on for S4 only, because S4 is the one step whose input holds everything the answer depends on |
| D56 | Every row of the impact tree says what its verdict is and where it comes from. Function rows now carry a confidence and state what they were decided from; a process the model did not name says so; a row below a greyed row says that it was never put to the model and how to change that | A unit row opened to cited facts and a confidence, a function row to "Model verdict · no fact cited", a process row to nothing | Your observation that Magnetic Resonance Imaging shows a verdict and R&D one level below does not. The deeper layers do not rest on company facts but on the article and the process catalogue; "no fact cited" read like a defect instead of saying that. The confidence is one more field per function in the S4 answer |

**What this costs.**

- Correcting a sentence takes one tab switch more: from the verdict that cites it to the Organisation tab and back.
- A run started after a fact changed makes one more model call, and the request that starts it waits for that call.
- There is no named sign-off of the organisation any more, and no number in the export that stands for its state. A real answer to "what did this run read" is a snapshot of the facts per run. That is a product feature and is not built; the facts sheet of the export shows the facts as they stand at export time.
- Changes to the organisation that are not facts (a unit taken out of scope, a function added) still do not mark verdicts for a re-check. That was true with the lock as well; without it nothing suggests otherwise.

**Checked after the change.** Demo run from scratch: 55 articles apply, 70 do not, 1 open, 449 model calls, as before. Agreement with the reference Excel unchanged (49 of 64); leak check passes. Tested: the first-run path in the browser (read scope and definitions, read the five sentences, jump to the group in the Organisation tab); correcting "is not a distributor" to "is a distributor through Ultrasound" and re-checking (the run derived again, kept the correction, did not write the old sentence back, one more article applies); answering the importer question with "no" and re-checking (the run turned the answer into "is not an importer" and the question closed); a run with no unit in scope is refused with the reason.

---

## 1. The challenge in one page

**Asked for** (from the challenge PDF):

| # | Deliverable | Where this spec covers it |
|---|---|---|
| 1 | A coded app of the High-Level Impact Assessment that a user can work through, end to end, with AI steps calling a real model, running on a laptop | Sections 4 to 10 |
| 2 | A 60-minute workshop-style presentation with a demo: problem understanding, questions for Philips and who to ask, the output and how it feeds the Detailed SOP Compliance Assessment | Sections 2, 6.3, 9, 11 |
| 3 | Assumptions stated where information is missing | Section 15 |
| 4 | How AI tools were used | Section 12.3 |
| 5 | On the day: 90 minutes to implement feedback live | Section 13 |

**What the PDF says about the problem**, which I treat as requirements:

- R1. Assess by section or article, not requirement by requirement.
- R2. The decision depends on company context (product groups, product types, subject matter areas, process areas), and every company defines these differently.
- R3. Today only the result is written down. Reasoning and open questions are lost.
- R4. The result is a hand-off: which teams look at which sections, and which SOPs go into the detailed assessment.
- R5. Per article the current Excel records: applies or not and why, the functional area responsible, the internal process affected.

**Constraints you added:** stack from `SETUP.md`; Docker for everything including the UI; Ollama as the model provider; UI close to REMATIQ's with better UX and the layout from the photo; the check layered and shown as a tree (the company first, then business unit, functions and processes), where the model greys out what does not apply and a person can verify, grey out or revert every node; run the EU AI Act and validate against the example Excel without any Excel data reaching the assessment.

**Scope guard.** The PDF asks for "a first rough version, not a polished result". Section 12 splits the work into P0 (the end-to-end path), P1 and P2. P0 alone answers the challenge.

---

## 2. How I understand the problem

**Who.** A Regulatory Affairs (RA) lead at a medical technology company. In the setting: Philips, business unit "BU-X". Philips is the tenant and sees only itself. There is no customer management in the app (settled in the group discussion: REMATIQ sells the software to Philips, Philips assesses its own products).

**When.** A regulation is new or revised. Before any Subject Matter Expert (SME) reads SOPs line by line, RA has to answer a chain of questions, each narrower than the one before:

1. Does this regulation concern the company at all, and in which role?
2. Per part of the regulation: does it concern us, which business unit, and why?
3. Which functional area has to act?
4. Which process, and therefore which SOPs, are affected?

The example Excel records questions 2 to 4 for one business unit. Question 1 is answered in someone's head before the Excel is opened. The app makes it an explicit first step (section 6.3).

**What goes wrong today.**

- It is slow. The EU AI Act has 113 articles and 13 annexes; the example Excel has about 90 assessed rows.
- It depends on knowledge in one person's head: what the BU sells, in which regulatory role, who owns which process.
- The Excel keeps the verdict but not the facts it rests on, and not the questions that were open. When a product or the regulation changes, nobody can tell which rows to revisit.
- The hand-off is a file. The SMEs who receive it get no context and the Detailed SOP Assessment starts from scratch.

**What Philips gets.**

- A first draft for every article in minutes to an hour, not weeks, with the reasoning attached.
- Every verdict tied to named company facts, so a changed fact shows which verdicts are stale.
- Open questions routed to the person who can answer them, not buried.
- A hand-off that opens the Detailed SOP Compliance Assessment with the right articles, SOPs and scope already filled in.

**Where it sits.** REMATIQ's existing product starts from a project with regulatory documents, SOP documents and a process scope, then assesses about 1,000 requirements one by one (the recording shows 1,078 for the Battery Regulation, with 16 marked applicable so far). The HLIA is the filter in front of it: it decides which articles and which SOPs are worth that effort.

---

## 3. What I worked from, and what each source told me

| Source | What I took from it |
|---|---|
| Challenge PDF | Requirements R1 to R5, deliverables, the 90-minute change round |
| Recording (frames only, see note) | REMATIQ's app structure: project with tabs Overview / Applicability-Compliance / Reports; left table of contents with status counters; requirement text in the middle; assessment cards on the right with a status select, a one-line rationale, a Verify button and SOP evidence links. The Overview form (regulatory documents, SOP documents, process type, description, scope with "Generate scope") is the shape my hand-off has to fill |
| Example Excel | Layout only: columns, grouping rows, label vocabularies. See section 8 for exactly what I read and what I did not |
| Group discussion transcript | Think input, process, output. Philips is the tenant. Staged check: business unit, then function, then process. A third verdict "more information required" that triggers a request to the function owner. Role switch in the demo. Mocked email notification. Nightly regulation watch as a story element. Pre-fetch what is expensive |
| Photo of the sketch | Screen layout: regulation on the left (table of contents and content), on the right a search box and two tabs, ① Org (tree: unit, product lines, functions) and ② Check |
| Brand extraction (`output.zip`) | Colour, type and shape tokens from rematiq.com, and the rule set "no shadows, no bold, small radii" |
| `philips-organigram.html` | Public Philips structure down to business unit level, with product lines and a confidence tag per claim. It becomes the public-research snapshot in section 6.2 |
| `SETUP.md` | The stack |

**Things that did not match, and what I did about them:**

- `SETUP.md` says the monorepo scaffold already exists in the folder. It does not; the folder holds only the source material. The build starts from an empty repo.
- `SETUP.md` names the Claude API. You asked for Ollama. The adapter keeps the provider behind one interface (section 7.6).
- `SETUP.md` is written for PowerShell on Windows. This machine is macOS. Commands will be given for both until I know the demo machine (open question Q1).
- The recording has an audio track. No transcription tool is installed here, so I read frames only and may have missed spoken explanations.
- The PDF lists "REMATIQ slides" as an attachment. They are not in the folder.
- The Docker daemon was not running when I checked. Ollama was, with three 27B Qwen builds installed.

---

## 4. Product concept

### 4.1 Input, process, output

```mermaid
flowchart LR
  subgraph Input
    R[Regulation<br/>chapters, sections, articles, annexes]
    P[Public research snapshot<br/>company structure]
    D[Internal documents<br/>product lines, functions, processes, SOP index]
  end
  subgraph Process
    O[1 Organisation<br/>AI drafts, user validates]
    A[2 Company check<br/>scope and roles, once]
    F[3 Article check<br/>company, unit, function, process]
    Q[Open questions<br/>to function owners]
    V[4 Review<br/>grey out, revert, verify]
  end
  subgraph Output
    H[Hand-off<br/>per function and per process]
    X[Excel in the customer's layout]
    N[Notifications to owners]
    S[Prefilled Detailed SOP<br/>Assessment projects]
  end
  R --> A
  R --> F
  P --> O
  D --> O
  O --> A --> F --> V
  F --> Q --> O
  V --> H --> X
  H --> N
  H --> S
```

### 4.2 People in the demo

| Persona | Role | Can do |
|---|---|---|
| David | RA lead for BU-X, owns the assessment | Everything: set up the organisation, run the check, review, notify, export |
| Anita | Function owner, R&D, BU-X | See her tasks, answer open questions, add process documentation, confirm or decline responsibility |
| Juan | Function owner, Quality, BU-X | Same as Anita |

There is no login. A persona switcher in the top bar changes the current user. *Since D52 the chosen user has a role, and the server filters and refuses by it.* Real authentication and SSO are out of scope (A9).

### 4.3 Stages

*Changed in 0.5: there is no stepper and no confirmation gate. The three tabs are the stages, and stage 2 writes facts instead of a role profile. The table shows the plan as first written.*

The assessment moves through visible stages. The top bar shows them as a stepper with a status and an owner each.

| Stage | Done when | Who |
|---|---|---|
| 1 Organisation | Org tree and company facts are validated and locked as a profile version (*no lock since 0.6*) | RA lead |
| 2 Company check | It is settled whether the company is in scope of this regulation and in which roles (section 6.3) | AI, then RA lead |
| 3 Article check | Every article has its tree: company, business units, functions, processes (section 5.4) | AI, then RA lead |
| 4 Open questions | All information requests are answered or waived | Function owners |
| 5 Review | Every article's tree is verified | RA lead |
| 6 Hand-off | Owners notified, export and SOP assessment payloads created | RA lead |

The check is layered, from the outside in: the company, then its business units, then their functions, then their processes. A layer is only checked where the layer above it applies. Stage 2 is the outermost layer done once for the whole regulation; stage 3 repeats all four layers per article.

Stages are a progress view, not a lock: the user can review while questions are still open. The one exception is stage 2. The article check does not start until the company's roles are confirmed, because a wrong role changes the verdict of dozens of articles at once.

---

## 5. User experience

### 5.1 Screen layout

One persistent split, as in the sketch. Regulation on the left, company and assessment on the right. Numbers in the mock-up are placeholders.

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ ▣ REMATIQ   Projects › EU AI Act · High-Level Impact Assessment      ①─②─③─④─⑤─⑥   🔔 2   David ▾ │
├──────────────────┬───────────────────────────────┬───────────────────────────────────────┤
│ REGULATIONS      │ CHAPTER III · SECTION 2       │ 🔍 Search organisation, articles…      │
│ ▾ EU AI Act      │ Article 10                    │ ┌ ① Organisation ┬ ② Check ┬ ③ Hand-off ┐ │
│   2024/1689      │ Data and data governance      │  Company check: in scope as provider,   │
│ ▸ EU MDR         │                               │  deployer · verified ✓         [Run ▸]  │
│                  │ 1. High-risk AI systems which │                                         │
│                  │ make use of techniques        │  Article 10              [Verify article]│
│ TABLE OF CONTENTS│ involving the training of AI  │  ▾ ● Philips           applies     AI    │
│ ▾ Ch. I    4/4 ● │ models with data shall be …   │  │   addressed to: provider · held ✓     │
│ ▾ Ch. III        │                               │  │ ▾ ● BU-X            applies     AI    │
│   ▾ Sec. 2       │ 2. Training, validation and   │  │ │ ▾ ● R&D           responsible AI    │
│     Art. 8   A ✓ │ testing data sets shall be …  │  │ │ │   ● 3.1.3 Detail designs → 2 SOPs │
│     Art. 9   A   │                               │  │ │ │   ○ 3.1.9 Monitor launch  greyed  │
│     Art. 10  A   │                               │  │ │ ▾ ● Quality    David ↺ (AI: greyed) │
│     Art. 11  ?   │                               │  │ │ │   ? 16.2.12 …  needs info → Juan  │
│ ▸ Ch. V    NA    │                               │  │ │ ▸ ○ Legal         greyed      AI    │
│ ─────────────────│                               │  │ ▸ ○ Unit B           greyed     AI    │
│ A 61  NA 58  ? 7 │                               │  │ ▸ ○ Group functions  greyed     AI    │
│ Verified 12/126  │                               │                                         │
└──────────────────┴───────────────────────────────┴───────────────────────────────────────┘
```

Column widths: table of contents 280 px, right pane 520 px, article text takes the rest. Minimum supported width 1280 px (laptop and projector). No mobile layout.

### 5.2 Left: regulation library and reader

- **Library.** A list of regulations. Selecting one expands its table of contents below. A regulation that arrived since the last visit carries a "New" marker (section 11, regulation watch).
- **Table of contents.** Chapter, section, article, annex. Each row shows the status letter of its verdict and a tick when verified. Chapters show a roll-up ("4/4", or "NA" when every article inside is not applicable). Clicking a row opens the text and selects the same article in the Check tab.
- **Counters.** Applicable, not applicable, needs info, not assessed, verified x of n. Clicking a counter filters the tree. This mirrors the legend in REMATIQ's app.
- **Reader.** The article text as published, with chapter and section as an eyebrow line. Read-only.

### 5.3 Right, tab ① Organisation

Purpose: build the company context the assessment depends on (R2), with the AI drafting and the user deciding.

Flow:

1. **Empty state.** One search field: "Which company?" The user types "Philips".
2. **Public structure.** The app loads the public-research snapshot for Philips and the model extracts the tree from it: group, segments, businesses, business units, product lines. The organigram draws in. Every node carries its source and a tag: confirmed (company's own publication), indication (third-party hint), or not published.
3. **Internal documents.** The user drops files: product portfolio, functions and responsible people, process landscape, SOP index. The model extracts additions and changes and shows them as *proposals* on the tree (new node, changed attribute), each with the quoted passage it came from.
4. **Validate.** The user accepts, edits or rejects each proposal, and can add or rename nodes by hand. Nothing proposed is used by the assessment until accepted.
5. **Scope and lock.** *Changed in 0.6: there is no lock; the user picks the units and continues.* The user picks the units to assess and locks the profile. The demo scope is BU-X, two contrasting units and the group functions (A12), so the check tree has something to grey out at every level. Locking creates a profile version; assessments record which version they used.

Two views of the same data:

- **Organigram** (boxes and lines) for group down to business unit.
- **Unit detail** for the selected unit: product lines with their regulatory attributes, functions with owners, processes with their SOPs, and the list of company facts (section 6.2). All editable inline.

### 5.4 Right, tab ② Check

Purpose: run the applicability check and review it. The check is layered and shown as a **tree**: the company at the root, then business units, then functions, then processes. The last three are the levels from the challenge document; the company is the layer in front of them that decides whether the article concerns Philips at all. The model fills the tree from the root down; a person verifies and can change any node.

**Regulation facts.** Above the tree, one line: "Rests on 5 facts about Royal Philips under the EU AI Act ›". It jumps to the Organisation tab, where the facts that say how the company falls under the regulation (section 6.3) are listed and corrected. Before the first run they are shown here once, read-only. *Changed in 0.5 and 0.6: this replaces the banner with the role profile and its "verified by".*

**The tree for one article:**

```
Article 10 · Data and data governance                                    [Verify article]

▾ ● Philips                                applies        AI · high
│     Addressed to: provider. Philips holds that role through BU-X and Hospital Patient Monitoring.  [F-07] [F-21]
│  ▾ ● BU-X (Computed Tomography)          applies        AI · medium
│  │     Places AI-enabled class IIb systems on the EU market under its own name.  [F-07] [F-12]
│  │  ▾ ● R&D                              responsible    AI · lead
│  │  │     ● 3.1.3 Detail designs         affected       AI      → 2 SOPs
│  │  │     ● 3.1.6 Verify designs         affected       AI      → 1 SOP
│  │  │     ○ 3.1.9 Monitor launch         greyed
│  │  ▾ ● Quality                          responsible    David, 5 Dec · was greyed by AI   ↺ revert
│  │  │     ? 16.2.12 Manage product risks needs info → Juan: "Is training data covered by …?"
│  │  ▸ ○ Legal                            greyed         AI   "No contractual or liability duty here."
│  │  ▸ ○ Clinical Affairs                 greyed         AI
│  ▸ ○ Hospital Patient Monitoring         greyed         David, 5 Dec · AI said applies            ↺ revert
│  ▸ ○ Oral Healthcare                     greyed         rule "Not a provider."  [F-31]
│  ▸ ○ Group functions                     greyed         rule "Holds the deployer role only; the article addresses providers."
```

And an article that stops at the first layer:

```
Article 66 · Tasks of the Board                                          [Verify article]

▸ ○ Philips                                greyed         AI · high
      Addressed to: an EU body. Philips holds none of the addressed roles.
      (all business units, functions and processes greyed with it)
```

The verdicts in both mock-ups are illustrations of the layout, not results.

**Node states.** Applies (full strength), greyed (does not apply; muted text, hollow marker), needs info (question mark and the addressee), not checked (dash). Each node shows who set its state (the model, a rule, or a named person) and a one-line reason. Reasons cite company facts as chips; clicking a chip opens the fact in the Organisation tab.

**How the tree is filled, layer by layer.**

| Layer | Question | Decided from | By |
|---|---|---|---|
| 0 Company | Does this article concern Philips at all? | Whom the article addresses, against the facts that say how Philips falls under the regulation (section 6.3) | Model |
| 1 Business unit | Which units does it concern? | First, whether the unit is among those through which the company falls under the article (the regulation facts name them). Then the article against the unit's products and facts. *Changed in 0.5: both by the model; the rule on roles is gone* | Model |
| 2 Function | Within such a unit, which functions have to act, and which leads? | The article against the unit's function list | Model |
| 3 Process | Under each responsible function, which of its processes are affected? | The article against that function's processes. SOPs follow from the process (section 7.2) | Model |

Two things fall out of the company layer:

- **Group functions.** Some duties land on the company, not on a business unit: duties that follow from using AI internally, for instance, concern People, IT or Legal at group level. "Group functions" is therefore a node beside the business units, with its own functions and processes, and is checked the same way.
- **Greyed means not checked below.** When a node is greyed, nothing under it is assessed. When the company is greyed for an article, that article costs one short model call and is finished.

**What a person can do on any node, including the company node.**

- **Grey out** a node that was marked as applying. Its subtree is greyed with it (shown as inherited, so the children's own verdicts are kept).
- **Bring back** a node that was greyed. Its children have never been checked, so the node offers "Check this branch", which runs the model for that subtree only. The person can also set the children by hand.
- **Revert** (↺) a manual change. The node returns to the model's or the rule's verdict.
- Add a comment to any change. Every change records who and when.
- **Verify article** confirms the whole tree for this article as it stands.

**Whole-regulation mode.** *Removed in 0.5 (D36).* The same tree without an article selected: each node shows how many articles reach it, and nodes that no article reaches are greyed. Clicking a node filters the table of contents on the left to the articles that reach it. Together with the per-article mode this is the two-way link between regulation and organisation, and it is already the hand-off in miniature.

**Around the tree.**

- **Run bar.** *(One status row since 0.5; no profile version since 0.6.)* Scope (units and profile version), model, "Run check" with progress ("47 of 126, about 18 min left"), pause and resume. A run survives a restart of the API (section 10.5).
- **Table view** (toggle, full width over the reader): one row per article and unit with verdict, lead function, processes, confidence, status. This is the Excel as a working surface, for scanning.
- **Review queue order.** Needs info first, then low confidence, then the rest in document order. Keyboard: `J`/`K` next and previous article, arrow keys in the tree, `G` grey out or bring back, `R` revert, `V` verify.
- **Bulk verify** for a chapter in which the company is greyed for every article, after reading the reasons.

The status letter in the table of contents on the left is derived from the tree: applicable when the company and at least one unit in scope apply, needs info when a node is waiting for an answer, not applicable when the company or every unit is greyed.

Rules that protect the human decision:

- A re-run of the model never changes a node a person has set. It stores the new model verdict beside it and shows the difference; revert then returns to the newest model verdict.
- When a company fact changes, including one about the regulation, every node that can rest on it is marked **stale**, and "Re-run stale" re-checks only those branches.

### 5.5 Right, tab ③ Hand-off

Purpose: turn verified verdicts into the output (R4). Detailed in section 9.

- Grouped by function: owner, articles, processes, SOPs.
- "Review and notify": preview of one message per owner, then send (mocked).
- Export: Excel in the customer's layout; JSON for the Detailed SOP Assessment.

### 5.6 Function owner view

When the persona is Anita, the app opens on **My tasks**: information requests addressed to her and the articles routed to her function. For each request she can answer in text, attach a document, or decline ("not my function", which returns it to the RA lead with a note). An answer becomes a proposed company fact; the RA lead sees it arrive and the affected articles turn stale.

### 5.7 What is better than the current REMATIQ screen, concretely

| # | In the recording | In this app |
|---|---|---|
| 1 | 1,078 requirement rows; 1,052 not assessed | 126 units (articles and annexes) with chapter roll-ups, sized for a first pass |
| 2 | Rationale cut off in a one-line field | Rationale shown in full, with the company facts it rests on as clickable chips |
| 3 | Two verdicts for applicability | A third verdict, needs info, that carries a question and an addressee (R3) |
| 4 | Regulation and company context on separate screens | Side by side, linked in both directions |
| 5 | Document order only | Review queue that puts uncertain items first; keyboard review |
| 6 | No signal when context changes | Stale markers and targeted re-run |
| 7 | Verify per row | Verify per article and per chapter |
| 8 | Applicability is one status per requirement | A layered tree per article: the company, which unit, which function, which process. What does not apply is greyed, not hidden, with its reason, and any node can be changed or reverted |

### 5.8 Visual design

Tokens come from the brand extraction (`DESIGN.md` in `output.zip`); density and component shapes come from the recording, because the marketing site is sparse and the app is dense.

| Token | Value | Use |
|---|---|---|
| Text | `#240032` (aubergine) | All text on light surfaces; muted text is the same hue at 60% |
| Canvas | `#FFFFFF` | Page |
| Panel | `#F3F1F5`, `#EDECF0` | Cards, table header, organigram background |
| Hairline | `#D3CCD6` | 1 px borders and connectors |
| Accent | `#C4A3FE` (lavender) | Selected state, organigram highlight, secondary button |
| Primary button | `#240032` fill, white text | Verify, Run check (as in the recording) |
| Hover | `#FF75FF` (pink) | Button hover only |
| Radius | 6 px controls, 10 px panels | No pills |
| Elevation | None | No shadows; depth by tone |
| Type | Inter 400/500, 13 to 14 px UI, 15 px reader | Suisse Intl is a commercial font, so Inter stands in |
| Labels | Roboto Mono 11 to 12 px, uppercase, +0.06em | Eyebrows, counters, IDs |

Deviations from the brand rules, deliberate:

- Muted text at 60% not 40%, because 40% fails contrast for small text and this is a working tool.
- Status colours do not exist in the brand. I define five, always paired with a letter so colour is never the only signal: Applicable (A), Not applicable (NA), Needs info (?), Not assessed (–), Verified (✓). Hues stay close to the chips in the recording.

Components: hand-written in the shadcn manner with these tokens (D27).

---

## 6. Company context

### 6.1 Model

```
Company (Philips)                                      company facts; facts per regulation (0.5)
├─ Group functions (Legal, People, IT, …)              ← checked like a unit
└─ Segment ─ Business ─ Business Unit (BU-X)          ← org units, a tree
     ├─ Product lines        attributes: device class, software, AI functions, markets, role
     ├─ Functions            R&D, Regulatory Affairs, Quality, Legal, …  each with an owner
     └─ Company facts        statements with a source, the only thing the AI may cite

Process catalogue (company-wide)                       ← numbered taxonomy
└─ Process ─ SOPs            each process has an owning function
```

Design choices:

- **Processes are stored as a company-wide catalogue and shown as a branch of the tree.** The process numbers in the example Excel (for instance 3.1.x, 16.2.x) look like a corporate process framework shared across units. Each process has an owning function, so the check tree can show business unit, then function, then that function's processes, without storing the catalogue once per unit. A unit can hide processes it does not run.
- **Product lines are not a level of the check tree.** The sketch draws product lines between unit and functions. I keep functions at unit level and let product lines carry the product facts, because one R&D function serves several lines (A5) and the challenge document's levels are unit, function, process. Product lines are visible in the Organisation tab and reach the check through the facts a verdict cites.
- **Company facts are first-class.** A fact is a short statement with an ID, a source and a status, for example "F-07: BU-X places its systems on the EU market under the Philips name." The AI may only justify a verdict with facts from this list. That is what makes reasoning traceable (R3) and staleness detectable.
- **A fact is about the company, never about the regulation.** "Our devices are class IIb under the MDR" is a fact. "Chapter V does not apply to us" is a conclusion and is not allowed in the profile. This rule is also part of the Excel isolation in section 8.

### 6.2 Where the context comes from

| Source | In the demo | Real model call? |
|---|---|---|
| Public research snapshot | Text prepared ahead of time from the Philips Annual Report and operating-model page (the content behind `philips-organigram.html`), stored in `data/public/philips/` | Yes, extraction runs live. Fetching is not live, to keep the demo independent of the network. The UI says "snapshot of 5 Dec 2026" |
| Internal documents | Four illustrative files in `data/demo-docs/`: product portfolio of BU-X, functions and owners, process landscape, SOP index | Yes, extraction runs live |
| Manual edits | Any node, attribute or fact | No |
| Answers from function owners | Become proposed facts | No |

The illustrative files are invented and marked as such inside the files. Public Philips facts keep the source and confidence tags from the organigram research.

### 6.3 How the company falls under one regulation

*Rewritten in 0.5. The first version of this section defined a "company check" with a role catalogue, scope criteria, a role profile and a confirmation step. What it became, and why, is in 0.5.*

This is the outermost layer of the check. Before any article is assessed, one thing is settled once per regulation: **is the company in scope at all, and as what?**

A regulation sorts organisations into categories and attaches duties to each. The EU AI Act and the MDR do it by role: provider, deployer, importer, distributor, manufacturer, authorised representative. Other regulations use size thresholds, sectors or kinds of activity. So the answer is not a structure of its own. It is a handful of **facts about the company, tagged with the regulation**:

```
F-26  Under the EU AI Act, Royal Philips is in scope: it is established in the Union, and its units
      place products with AI functions on the EU market and use AI systems themselves.
F-27  Under the EU AI Act, Royal Philips is a provider through Magnetic Resonance Imaging, Computed
      Tomography, Ultrasound, Image Guided Therapy Systems and Image Guided Therapy Devices: ...
F-28  Under the EU AI Act, Royal Philips is a deployer at company level: it uses AI systems internally ...
F-29  Under the EU AI Act, Royal Philips is not an authorised representative: ...
F-30  Under the EU AI Act, Royal Philips is not a distributor: ...
```

(Output of the mock for the demo data.)

**How they come about.**

1. **Derive (S1).** The model reads the scope and definition articles and the general company facts. It writes one fact for scope, one for each category the company falls into (naming the units, or "at company level"), and one for each category it clearly does not fall into. Each names the article it rests on and the company facts it follows from.
2. **Ask.** Where the facts do not settle a category that carries duties, the model writes no fact. It asks a question, which joins the open questions (for the EU AI Act in the demo: "does any unit act as importer?").
3. **Correct.** A person edits a sentence, removes it or adds one: "Royal Philips is also an importer" is enough. A fact a person wrote or corrected is kept when the step runs again (D39).
4. **Use.** S2 and S3 receive these facts with every article, listed before all other facts. A verdict cites the fact it rests on: "Addressed to importers only. Royal Philips is none of these. [F-31]".

**Outcomes.**

- **In scope**, with the categories stated. The article check can start; starting it is the sign-off (D35).
- **Out of scope.** One fact says so and why. Every article then comes back as "does not apply" citing it. "This regulation does not concern us, because …" is a complete result, and today it is rarely written down.
- **Open.** A category is not settled. Articles addressed only to it come back as "needs information" and point to the question. The answer becomes a fact; the next re-check turns it into the statement about the regulation.

**Why once per regulation and not per article.** It is the decision with the most leverage: one category answered wrongly changes dozens of article verdicts in the same direction. Decided once and written down, it is read 126 times instead of being inferred 126 times, and a reviewer corrects one sentence instead of many verdicts.

**What a change does.** Adding, editing or removing such a fact marks every verdict of that regulation for a re-check. Changing a general company fact marks the verdicts that can rest on it; the re-check then reads the scope and definition articles again first, so the sentences about the regulation follow the company facts without a separate step (0.6).

**Where they are shown.** In the Organisation tab, on the company, in a group per regulation below the general facts (0.6). The Check tab points there.

**What to ask Philips, and whom.** The open lines of the company check are the workshop agenda for the presentation. For the EU AI Act I expect questions of this kind:

| Topic | Question | Who at Philips |
|---|---|---|
| AI in products | Which product lines contain software that infers outputs from data (machine learning or other AI techniques)? | R&D lead, software architects |
| Regulatory role | For those products, are we the manufacturer placing them on the EU market under our name? Do we also import or distribute third-party AI products? | Regulatory Affairs |
| Device class | Which MDR or IVDR class do they have, and does conformity assessment involve a notified body? | Regulatory Affairs |
| Own use of AI | Does the company use AI systems internally (engineering, HR, service)? In which processes, and who owns them? | IT, HR, Operations |
| General-purpose AI | Do we develop general-purpose AI models, or build on third-party ones inside products? | R&D, Innovation & Technology |
| Interaction and content | Do products interact directly with patients or generate synthetic content? Any emotion recognition or biometric categorisation? | Product management, Clinical Affairs |
| Data | Which data is used to train and test, and does it include special categories of personal data? | R&D, Privacy office |
| Existing system | Which QMS, risk management and post-market processes already exist and who owns them? Is there a process catalogue with SOP mapping? | Quality, process owners |
| Organisation | Who is responsible per function in each unit and at group level? Who decides when responsibility is unclear? | BU leadership, RA lead |
| Programme | Is there an AI Act programme or project manager already? | Legal, RA lead |

The first five rows settle the company layer; the rest feed the unit, function and process layers. The right-hand column is my assumption about a typical medtech organisation (A6).

---

## 7. AI design

### 7.1 Steps

| Step | Layer | Input | Output | Calls |
|---|---|---|---|---|
| S0 Organisation extraction | | Document text, current tree | Proposed nodes, attributes and facts, each with a quoted source | One per document chunk |
| S1 Regulation facts | Company, per regulation | Scope and definition articles, general company facts, statements a person already set | Facts that say how the company falls under the regulation, each with its article and the facts it follows from; open questions | One per regulation |
| S2 Company check | 0 Company, per article | One article, the regulation facts, company-level facts | Addressee in a few words, nature of the article, state for the company, reason, cited facts, where it lands (business units, group functions), open questions | One per article, short |
| Rule | 1 Business unit | S2 result | Where S2 places the article at group level only, the business units are greyed, and the other way round. *Changed in 0.5: the rule on roles is gone* | None |
| S3 Business-unit check | 1 Business unit | One article that applies to the company, the regulation facts, the candidate units with their facts | Per unit: state, reason, cited facts, confidence, open questions | One per article that reaches this layer |
| S4 Function and process check | 2 Function, 3 Process | One article, one unit that applies, the unit's functions, each function's processes | Per function: state, reason, lead or not; per responsible function: affected processes with reasons; open questions | One per article and set of functions; units with the same functions share the answer (D55) |
| S5 Hand-off scope text | | Verified articles per process | Process scope paragraph for the Detailed SOP Assessment | One per process |
| S6 Notification text | | Hand-off entries per owner | Message draft | One per owner |

S1 to S4 are the core. S0, S5 and S6 are convenience; each has a non-AI fallback (manual entry, template text).

**Why one step per layer and not one prompt per article.** Each step asks one kind of question with only the context that question needs, which is more reliable on a local model. The layers also save work from the outside in: an article the company layer greys never reaches S3 or S4, and S4 runs only for units that apply. It matches REMATIQ's own split of "Applicability" and "Assess & check", and the staged check from the group discussion.

**Why not one call per tree node.** A call per unit, per function and per process would be several thousand calls for one regulation. The tree is how results are shown and edited; S3 fills layer 1 for all candidate units in one call, and S4 fills layers 2 and 3 for one unit in one call. "Check this branch" (section 5.4) is S4 for one unit, or S4 restricted to one function.

**Where a rule is better than the model.** *Dropped in 0.5 (D34): with roles as plain facts there is no structure for code to compare. The paragraph records the first design.* Matching "roles addressed" against "roles held" is set logic. The model reads the article and names the addressed roles; code does the comparison. If the model's company verdict contradicts that comparison (an obligation addressed only to roles Philips does not hold, yet marked as applying), the node is kept but flagged low confidence and put at the front of the review queue.

### 7.2 Output schemas (zod, in `packages/shared`)

```ts
// S1: once per regulation (as built after 0.5)
RegulationFacts = {
  facts: Array<{ statement: string,          // self-contained, names the regulation and the company
                 articleRef: string,         // the article the statement rests on
                 basedOnFactIds: string[] }>,
  openQuestions: Array<{ question: string, askFunction: string | null }>
}

// S2: one call per article (layer 0)
CompanyCheck = {
  addressee: string,              // whom the article addresses, in the regulation's own terms
  nature: "obligation" | "scope_or_definition" | "procedure_of_others" | "final_provision",
  state: "applies" | "does_not_apply" | "needs_info",
  reason: string,                 // 1 to 3 sentences
  citedFactIds: string[],         // regulation facts and company-level facts
  confidence: "low" | "medium" | "high",
  landsIn: Array<"business_units" | "group_functions">,
  openQuestions: Array<{ question: string, askFunctionId: string | null }>
}

// S3: one call per article that applies to the company; one entry per candidate unit (layer 1)
UnitCheck = {
  units: Array<{
    unitId: string,               // enum: candidate units; each exactly once
    state: "applies" | "does_not_apply" | "needs_info",
    reason: string,
    citedFactIds: string[],       // facts of this unit or of the company
    confidence: "low" | "medium" | "high",
    openQuestions: Array<{ question: string, askFunctionId: string | null }>
  }>
}

// S4: one call per article and set of functions (layers 2 and 3); every applying unit with these functions uses it (D55)
BranchCheck = {
  functions: Array<{
    functionId: string,           // enum: the functions given; each exactly once. The id is the kind of function, the same in every unit
    state: "responsible" | "not_responsible" | "needs_info",
    lead: boolean,                // at least one responsible function is lead
    reason: string,               // one sentence, also for "not_responsible"
    confidence: "low" | "medium" | "high",   // D56
    processes: Array<{ processId: string, reason: string }>   // only processes owned by this function
  }>,
  openQuestions: Array<{ question: string, askFunctionId: string | null }>
}
```

Each entry becomes one node verdict in the database (section 10.4). Processes the model does not list under a responsible function are greyed without a reason of their own; the row says that the model did not name them (D56).

Validation beyond the schema: every candidate unit and every function appears exactly once; a process may only appear under its owning function; a function that is not responsible has no processes; an addressed role whose match is "unknown" forces `needs_info` and links the open scoping question.

`nature` and `lead` are not in the customer's Excel. `nature` is there because "applicable" hides a difference that matters downstream: a definition article applies for information, an obligation article needs an SOP check. Only obligations with processes go into the Detailed SOP Assessment by default. `lead` separates the function that coordinates from those that contribute; the Excel's "Functional Area(s)" column maps to the lead functions.

SOPs are **not** chosen by the model. They follow from the chosen processes through the catalogue's process-to-SOP mapping. The model has no SOP content at this stage and would be guessing.

### 7.3 Grounding rules

1. The model sees only what its layer needs: the article text, and the regulation facts (company and unit layer), unit facts (unit layer), or the function list and process catalogue (function and process layers). No web access, no retrieval over other customers, no examples from the reference Excel.
2. Functions and processes are closed lists passed as JSON-schema enums. Free text is impossible.
3. Every cited fact ID is checked against the profile. An unknown ID fails validation.
4. If the facts do not settle the verdict, the instruction is to return `needs_info` with a question, not to assume.
5. Output is validated with zod. One retry with the validation error appended. After that the article is marked "failed" and stays in the queue for manual assessment.
6. Temperature 0 and a fixed seed, so a re-run with unchanged inputs gives the same draft.
7. Every call is stored: model name and digest, prompt version, input hash, output, duration.

### 7.4 The needs-info loop

```mermaid
sequenceDiagram
  participant AI
  participant RA as RA lead (David)
  participant FO as Function owner (Anita)
  AI->>RA: Article 10: needs info. "Which data sets are used to train …?" → R&D
  RA->>FO: Review and notify (in-app task + mocked email)
  FO->>RA: Answer, optionally a document
  RA->>RA: Accept answer as company fact F-23
  Note over RA: Drafts that had this question or cite changed facts turn stale
  RA->>AI: Re-run stale (only those articles)
  AI->>RA: Article 10: applicable, cites F-23
```

A question can be raised at any layer. At the company layer it is a category the facts do not settle ("do we import third-party AI products?"). At the function and process layers it is, for example, "no process in the catalogue covers data governance; who owns it?" That is the case from the discussion where process documentation is missing: the request to the owner then asks for the process documentation, and the uploaded file goes through S0.

### 7.5 Units and granularity

- On the regulation side the unit of assessment is the article or annex (126 for the EU AI Act). This follows R1 and the Excel.
- On the company side there is one tree per article: company, the units in scope plus group functions, their functions, those functions' processes.
- Chapters and sections are roll-ups in the UI, not separate AI verdicts, in P0.
- P2 optimisation: a chapter-level company check that proposes "does not apply" for a whole chapter when no article in it addresses a role the company holds. I leave it out of P0 because a wrong chapter verdict hides several articles at once, and because the per-article company check is already the cheapest call in the run.

### 7.6 Provider and model

- **Adapter.** `apps/api/src/llm/` exposes one function, `runTask(prompt, input)`, and one interface, `LlmProvider { name, model, generate(request) }`. Two providers are registered: `mock` (default, section 0) and `ollama`, which uses the chat endpoint with the JSON schema passed as the output format. A further provider (Claude, Azure OpenAI) is one more file and one line in `llm/index.ts`. REMATIQ runs Azure OpenAI in production; the adapter is the answer to "how would this move to our stack".
- **Why a local model is a feature, not only a stand-in.** Company structure and process documentation never leave the laptop. For a customer who wants this inside its own infrastructure, that is the deployment story.
- **Where Ollama runs.** On the host, not in Docker. Containers on macOS and Windows cannot use the GPU, and CPU inference of a 27B model is not usable. The API container reaches it at `http://host.docker.internal:11434`.
- **Model.** Configurable through `LLM_MODEL`, and per step through `LLM_MODEL_<STEP>` (D54). Installed today: three Qwen 27B builds (12 to 16 GB), all community "uncensored" or "abliterated" variants. They work, but I recommend pulling a stock model before presenting a compliance tool (Q2).
- **Settings to fix explicitly:** context window (`num_ctx`, at least 16k; Ollama's default can silently truncate a long article plus profile), thinking off unless the spike shows it is needed, temperature 0.

### 7.7 Performance budget

Estimate before measuring, for three business units plus group functions in scope:

| Step | Calls | Size |
|---|---|---|
| S1 | 1 to 2 | Long input (scope and definition articles), once |
| S2 | 126 | Short: one article, the regulation facts |
| S3 | About 60 to 80 (articles that apply to the company) | Medium |
| S4 | About 80 to 150 (per article and applying unit) | Longest output: one line per function |

At 5 to 30 seconds per call on a 27B model on this machine, a full run is roughly 45 to 120 minutes, sequential. The layering is what keeps it there: the company layer stops most articles before the expensive steps.

Consequences for the design:

- The full run is a durable background workflow, started before the demo, resumable.
- The demo shows the saved run and re-runs single articles or single branches live (10 to 60 seconds, visible).
- Milestone M0 measures five articles on two model sizes before anything else is built, because model choice changes this budget by a factor of three or more.
- Memory: a 12 GB model plus Docker Desktop plus a browser is tight on 24 GB. Docker's VM gets a 4 GB limit.

### 7.8 Observability

Every model call is stored in the database (`LlmCall`) and reachable from every tree node under "How was this decided?": prompt version, facts supplied, raw output, duration. Langfuse stays optional and off by default: sending prompts to a cloud service contradicts the local-only story unless the user opts in.
### 7.9 Token use: measured, and options to lower it

You asked whether a small model could take the yes/no decisions, and for more ways to use fewer tokens. I measured before proposing. The figures are from the last full run on the EU AI Act stored in the database (mock provider; five business units and the group functions received S4 calls), counted as characters divided by four, so they are estimates of size, not a bill.

| Step | Calls | Tokens in | Tokens out | What one call carries |
|---|---|---|---|---|
| S2 company | 126 | 257,000 | 10,000 | instructions 810, facts 490, article 700 |
| S3 units | 55 | 146,000 | 23,000 | instructions 540, unit facts 2,010, article 880 |
| S4 functions and processes | 263 | 608,000 | 77,000 | instructions 560, article 900, catalogue 750 |
| Total | 444 | 1,011,000 | 110,000 | |

What the table says:

- **Nine tenths of the tokens are input.** A shorter answer saves little; a yes/no answer instead of a reason would save about 1 % at the company step and lose the "why".
- **S4 is 60 % of the input and 70 % of the output.** The company step, which looks like the obvious target, is a quarter.
- **The same text is sent again and again.** The article text is 37 % of all input: 126 articles are sent 444 times. The instructions are 27 %, the facts 17 %, the catalogue of functions and processes 19 %.

A smaller model does not change any of these numbers. It reads the same input at a lower price per token and faster. That is what D54 makes testable. The options below lower the numbers themselves. They are ordered by what they save. Options 1 and 2 are built for S4 (D55), and with them the unit left the S4 prompt, which is the S4 half of option 5; the others are not built.

| # | Option | Saves (of a full run) | Price |
|---|---|---|---|
| 1 | **Decide functions and processes once per article, not once per unit.** The S4 prompt does not contain a single fact about the unit, only its name. The business units share one catalogue of functions and processes, so the question is the same for each of them; only the group functions have another. In the stored run, 263 calls cover only 90 different pairs of article and catalogue, and the answers within a pair are identical. Take the unit name out of the prompt and store the answer under its input | 173 of 263 S4 calls: about 40 % of input, 45 % of output | The reason on a function row no longer names the unit. A unit that is organised differently has a different catalogue and still gets its own call. A reviewer's override stays per unit |
| 2 | **Store every answer under its input** (prompt version plus the exact input). The same question is never paid twice: a re-check after a fact change only pays for the articles whose input really changed. Option 1 is this mechanism applied to S4 | Every repeated run; nothing on the first | A stored answer hides that a model would answer differently the second time. With temperature 0 that is the intention |
| 3 | **Do not send the article down again.** S3 and S4 receive the full article a second and third time. The company step could pass down the sentences that carry the duty | Up to 28 % of input (13 % after option 1) | The lower steps decide on an extract. Choosing processes needs the detail of long articles (Article 10 on data, Annex IV), so I would try it for S3 only, and measure |
| 4 | **Read each article once per regulation.** Who an article addresses and what kind of article it is does not depend on the company. Stored with the regulation, it is paid once and reused for every customer and every re-run; the company step shrinks to matching the addressee against the regulation facts | Most of S2 (25 % of input) from the second company on | Two steps where one was. The match is where D34 moved from a code rule to the model, so it stays a model step, only a small one |
| 5 | **Order the prompt so the provider's cache applies.** Instructions and facts are identical for all calls of a step and already come first in S2. S4 names the unit before the article; with the unit last, calls for one article share nine tenths of their prompt | No fewer tokens; hosted providers bill a cached prefix at a fraction, a local model skips re-reading it | None. A change of order in two prompt files |
| 6 | **List only responsible functions in the S4 answer.** Today every function is answered, most with "not responsible" and a sentence | About a third of all output | A greyed function row shows a fixed sentence instead of the model's own reason. Output tokens cost several times more than input at hosted providers, so this is worth more than its share |
| 7 | **Send a step only the facts it can use.** S3 carries 2,010 tokens of unit facts per call | 5 to 10 % of input | The fact that was filtered out may be the one that would have turned "applies" into "open". Low saving for a real risk; last on my list |
| 8 | **Batch interface of a hosted provider.** The run is a background job already and does not need an answer within seconds | No fewer tokens; a lower price | Results arrive later, so the live progress in the table of contents is lost for full runs |

Already in place, and the reason the run is not three times larger: the layering (71 of 126 articles end after one call), one S3 call for all units of an article, re-checks limited to articles whose facts changed, an answer constrained to the schema so a retry is rare, and no thinking tokens.

Left out on purpose: the chapter-level check from 7.5. It saves at most part of S2, and a wrong verdict hides a whole chapter.

My order: 1 with 2 (largest, and the answer does not change), then 5 and 6 (cheap), then measure 3 and 4 against the eval before deciding.

**After building 1 and 2** (same full run, fresh copy, mock):

| Step | Calls before | Calls after | Tokens in before | Tokens in after | Tokens out before | Tokens out after |
|---|---|---|---|---|---|---|
| S4 functions and processes | 263 | 90 | 608,000 | 202,000 | 77,000 | 29,000 |
| Whole run (S2 to S4) | 444 | 271 | 1,011,000 | 605,000 | 110,000 | 62,000 |

All 3,890 verdicts are identical to the run before the change. This is exact with the mock, which never looked at the unit. A real model that was shown the unit name might have worded its reasons differently per unit; it now gives one answer.

---

## 8. Keeping the Excel out of the assessment, and using it to validate

You asked that no data leaks from the example Excel into the assessment. I treat the Excel as a **held-out reference**: it may define the output format, it may score the result, it must not shape the result.

### 8.1 What counts as a leak

| Excel content | Used for | Allowed in the app? |
|---|---|---|
| Column layout, grouping rows, sheet structure | Export format | Yes. It is the customer's template |
| Verdict labels (Yes, N/A) | Mapping in export and evaluation | Yes |
| Per-row verdict, rationale, function, process | Scoring only | **No**, anywhere |
| Chapter header rows that contain a conclusion | Scoring only | **No** |
| Article titles and text in column B | Nothing | **No.** Regulation text comes from EUR-Lex only |
| Function names and process numbers as a vocabulary | See 8.3 | Decision needed (D7) |

### 8.2 Safeguards

1. **Physical separation.** The Excel moves to `eval/reference/`. That folder is excluded from every Docker build context and is not mounted into any container. No code under `apps/` or `packages/db` or `data/` reads it.
2. **One reader.** Only the evaluation CLI in `packages/eval` opens the file. It runs on the host, reads assessment results through the API, and writes a report. It has no write access to the app.
3. **No examples from it.** Prompts contain no few-shot examples from the EU AI Act at all. If examples are needed they come from a different regulation.
4. **Profile rule.** Company facts are statements about the company with a source (section 6.1). A check in the seed script rejects facts that mention an article or chapter number.
5. **Automated leak check.** `pnpm eval:leakcheck` builds 6-word shingles from the Excel's rationale column and fails if any appears in `data/`, in prompt files or in seed output. It runs before every evaluation.
6. **No tuning on the test set.** Adjusting prompts until the numbers match the Excel is a leak through the developer. The reference is split by chapter: a development part (about 30%) that I may look at while tuning, and a held-out part that is scored and reported but whose individual rows I do not inspect until the prompts are frozen. The report states both numbers.

### 8.3 The vocabulary question

To score "functional area" and "process", the app's answer and the Excel would have to use the same labels. I saw two options and recommended the second:

- **A. Independent taxonomy.** I invent functions and processes. Clean, but the two columns cannot be scored against the Excel.
- **B. Shared label space with distractors.** The catalogue contains the Excel's labels among many others.

**Decided: A** (your answer, D23). The Excel is an example from another company, so its labels say nothing about Philips, and using them would bring Excel content into the assessment for no gain. Functions and processes are judged by a person in the review. The leak check reports any Excel label that turns up in the repository; today it finds two terms every medtech company uses ("Regulatory Affairs", "post-market surveillance").

### 8.4 Disclosure: what I read while writing this spec

To design the export and this section I inspected the Excel programmatically and read: the three header rows, the grouping rows (chapter and section titles), and the distinct values with counts of the verdict, function and process columns. Three chapter rows carry a short conclusion in their title, which I therefore saw. I did not read the rationale column or any row-level combination of article and verdict. The company profile will be written from public Philips sources and the challenge PDF.

### 8.5 Evaluation

`pnpm eval` reads the reference Excel and the app's verdicts (over the API) and compares applicability per article and annex. It writes `eval/out/comparison-<regulation>-<provider>.md` and prints totals only.

- Agreement rate and a two-by-two table (reference applicable or not, app applicable or not). Articles the app leaves open are counted separately, not as errors.
- The articles are split by a fixed rule into a development third and a held-out rest. Disagreements are listed for the development split only, so that prompt work cannot be fitted to the whole reference.
- Functions and processes are not compared (8.3).

**How to read it.** The PDF calls the Excel "an approach how this could have been done", and it assesses a different company. The figure shows whether the app is in a plausible range. First result, mock provider: 49 of 64 comparable rows agree (76.6 %). I expected a model to reach above 80 % and will report whatever it is.

---

## 9. Output and hand-off to the Detailed SOP Compliance Assessment

Three forms of the same verified data.

**9.1 Hand-off view (in the app).** Per function: owner, articles with verdict and rationale, processes, SOPs, open items. Per process: the articles that affect it and the SOPs under it. This answers "which teams look at which sections, and which SOPs go into the detailed assessment" directly.

**9.2 Excel export.** Sheet 1 reproduces the customer's layout: the same seven columns and the same chapter and section grouping rows, so it can replace the manual file. Sheet 2 adds what the manual file lacks: confidence, cited facts, open questions and answers, reviewer, verification date, model and prompt version.

**9.3 Detailed SOP Assessment projects.** The recording shows what a project needs: regulatory documents, SOP documents, process type, process description, process scope. The hand-off generates one project proposal per affected process:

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
  "source": { "hliaRunId": "…", "profileVersion": 3, "verifiedBy": "David", "verifiedAt": "…" }
}
```

The effect on the detailed assessment: it starts with the applicable articles preselected and the right SOPs attached, and the "not applicable" verdicts with their rationale are already there for the requirements under the excluded articles. In the Battery Regulation recording that would have removed most of the 1,052 unassessed rows from the SME's queue. I do not know REMATIQ's import format, so this is a JSON file and a screen, not an integration (A8).

**9.4 Notifications.** *As built after D51: the app drafts the message and offers it for copying. It sends nothing and keeps no record of what was sent; the rest of this paragraph is the first plan.* "Review and notify" drafts one message per function owner: what was assessed, which articles concern them, what they need to do (confirm responsibility, answer questions, send process documentation), and a link into the app. The RA lead edits and sends. Sending is mocked: messages go to an outbox table and an in-app inbox; with the optional Mailpit container they are real SMTP messages visible in a local web mail client.

---

## 10. Architecture

### 10.1 Stack

As in `SETUP.md`, with these changes: the model sits behind a provider interface with a mock as default and Ollama as the first real provider (your instructions); the web app is containerised (your instruction); DBOS is replaced by a small run engine for now (D25); Langfuse is left out (section 7.8). The table shows the stack as built.

| Layer | Choice |
|---|---|
| Monorepo | pnpm workspaces, Turborepo, TypeScript strict |
| Web | React 19, Vite, Tailwind 4, TanStack Query, hand-written components; served by nginx in Docker |
| API | Express, run with tsx; zod validation on every model answer |
| Workflow | In-process run engine, state per article in Postgres (D25) |
| Database | PostgreSQL 16 (pgvector image, vector unused), Prisma |
| AI | Provider interface: `mock` (default), `ollama` on the host |
| Export | ExcelJS |
| Documents | Text and Markdown upload |

### 10.2 Containers

```mermaid
flowchart LR
  B[Browser] -->|:8088| W[web<br/>nginx, static build,<br/>proxies /api]
  W --> A[api<br/>Express + run engine]
  A --> PG[(postgres)]
  A -->|host.docker.internal:11434| O[Ollama on host<br/>GPU]
  E[eval CLI on host] -->|HTTP read| A
  E --> X[(eval/reference/*.xlsx)]
```

- `docker compose up --build -d` starts postgres, api and web. The app is at `http://localhost:8088`. The API container creates the tables and loads the regulations on start.
- For the 90-minute change round: `pnpm db:up` and `pnpm dev` run api and web on the host with hot reload, with only postgres in Docker.
- Container images use a Node LTS base, so the host's Node version (25 here) does not matter.
- Uploaded documents are stored as text in Postgres.

### 10.3 Repository layout

```
apps/web                 UI
apps/api                 routes, workflows, llm adapter, prompts (versioned files)
packages/shared          zod schemas and types
packages/db              Prisma schema, migrations, seed
packages/eval            evaluation and leak check (host only)
data/regulations         parsed regulations (JSON), generated by scripts/ingest
data/public/philips      public research snapshot
data/demo-docs           illustrative internal documents
eval/reference           the example Excel (never in a build context)
docs                     this spec, setup, source material, AI usage log
```

### 10.4 Data model (Prisma, indicative)

| Model | Purpose |
|---|---|
| `Regulation`, `RegNode` | Regulation and its tree (chapter, section, article, annex) with number, title, text, order |
| `OrgUnit` | Tree of group, segment, business, unit, product line; attributes as JSON; status proposed or confirmed; source |
| `Function`, `FunctionOwner` | Function catalogue and the responsible person per unit |
| `Person` | Demo personas |
| `Process`, `Sop` | Process catalogue with owning function; SOP index per process |
| `Fact` | Company fact: unit, statement, source, status. With a `regulationId` it says how the company falls under that regulation and is only given to checks of that regulation |
| `Document` | Uploaded file and extracted text |
| `ProfileVersion` | Locked snapshot the assessment ran against. *Removed in 0.6 (D44)* |
| `AssessmentRun` | Regulation, unit, profile version, model, prompt version, status, workflow ID |
| `ScopeCheck` | That S1 ran for a regulation: open questions, model, who and when. The statements themselves are rows of `Fact` with a `regulationId` (0.5) |
| `NodeVerdict` | One row per article, run and tree node (company, unit, function or process). Model or rule verdict with reason, cited facts and confidence; separately the human state with person, time and comment. Effective state is the human one if set. Revert clears the human state. Also holds the stale flag |
| `ArticleReview` | Verification of an article's whole tree: reviewer, time |
| `InfoRequest` | Open question: article, addressee, status, answer, resulting fact |
| `OutboxMessage` | Mocked notifications. *Removed (D51)* |
| `LlmCall` | Trace of every model call |
| `Handoff` | Snapshot of the exported hand-off |

### 10.5 Workflow

`startRun(regulationId, mode, by)` in `services/run.ts` requires that S1 has run for the regulation, and records who started it. Each article is then a sequence of steps: S2; if the company applies, S3; then S4 for each unit that applies. Each step writes its node verdicts. The run row counts finished articles, so a pause, a crash or a laptop sleep resumes at the next unchecked article; runs still marked as running are picked up when the API starts. Mode `stale` re-checks only articles whose facts changed. `RUN_CONCURRENCY` sets how many articles are checked at once (1 for a local model on one GPU). The UI polls the run once a second while it is active.

The plan named DBOS for this, with a plain queue as the fallback. I took the fallback (D25): it was the faster way to a working run, and DBOS would replace this one file without touching the data model or the UI.

### 10.6 Regulation ingestion

`scripts/ingest` downloads the consolidated text from EUR-Lex once, parses it into the tree, and writes `data/regulations/eu-ai-act.json`, which is committed. The app never fetches at run time. EU legal texts may be reused. If EUR-Lex blocks automated download, the HTML is saved by hand and parsed from disk.

---

## 11. Demo storyline and extras

Seven to ten minutes inside the 60-minute presentation.

1. **Notification.** David opens the app. The bell shows "New regulation available". The regulation watch found it overnight. He opens the EU AI Act; chapters and articles unfold on the left.
2. **Organisation.** The right side is empty. He types "Philips". The organigram draws in from the public snapshot. He drops four internal documents; proposals appear on BU-X: product lines, functions with owners, processes. He corrects one, accepts the rest, locks the profile.
3. **Regulation facts.** In the Check tab the model reads the scope and definition articles and writes how Philips falls under the regulation: in scope, provider through five units, deployer at company level, one category left open as a question. He reads the five sentences and corrects one. This runs live; it is one call.
4. **Article check.** The saved run is loaded. He clicks through three articles: one where the company itself is greyed, one where BU-X applies and a sibling unit is greyed, one that lands on group functions. He re-runs one article live to show real model calls and the trace. He disagrees with one greyed function, brings it back, runs "Check this branch", then reverts a change to show that nothing is lost.
5. **Needs info.** One article asks a question for R&D. He sends "Review and notify".
6. **Role switch.** As Anita: one task, the question. She answers and attaches a short process description.
7. **Targeted re-check.** As David: the answer arrives as a proposed fact, three articles turn stale, "Re-run stale" updates only those.
8. **Hand-off.** By function and by process. Export to Excel; open one prefilled Detailed SOP Assessment project.
9. **Validation.** The evaluation report against the manual Excel: agreement numbers and three interesting disagreements.

Extras ("cherries"), all P2 and all clearly labelled as simulated where they are:

- **Regulation watch.** Not built (section 0). In the story, REMATIQ maintains the regulation database centrally and customer installations subscribe to it.
- **Mailpit** for real-looking email.
- **Escalation.** A declined task goes to the owner's manager from the org tree.

---

## 12. Scope, order and working method

### 12.1 Priorities

| P | Item |
|---|---|
| P0 | Docker stack; EU AI Act ingested; regulation browser; BU-X profile from seed documents with AI extraction, editing and lock; the company check (S1) with validation; the layered article check (S2 to S4) over all articles as a durable run; the check tree with grey out, bring back, revert and verify; hand-off view; Excel export; evaluation CLI and leak check |
| P1 | Needs-info loop with persona switch and targeted re-run; stale markers; "Check this branch"; whole-regulation mode of the tree (removed in 0.5); table view; JSON project proposals with generated scope (S5); trace drawer |
| P2 | Public-snapshot search step with animated organigram; regulation watch; notification drafting (S6) and Mailpit; chapter-level company check; escalation; second regulation ingested |

### 12.2 Milestones

| M | Content | Result |
|---|---|---|
| M0 | Spike: Ollama structured output on five articles, two model sizes, timing | Model and settings chosen; budget in 7.7 confirmed or corrected |
| M1 | Scaffold, compose file with web container, Prisma schema, seed, ingestion | `docker compose up` shows the regulation in the database |
| M2 | Regulation library and reader | Left side works |
| M3 | Organisation: upload, extraction, proposals, edit, lock | Tab ① works |
| M4 | Company check, layered assessment workflow, check tree, review | Tab ② works; full run saved |
| M5 | Hand-off view and Excel export | Tab ③ works; P0 complete |
| M6 | Evaluation and leak check; prompt tuning on the development split | Report |
| M7 | P1 items, then P2 as time allows | Demo storyline complete |

### 12.3 How AI tools are used

The challenge asks to show this. I keep `docs/AI_USAGE.md` as a short log: what was delegated to the coding assistant (scaffold, parsing, UI components), what was decided by a person (scope, the isolation rules, the profile facts, review of every prompt), and where the assistant was wrong. This spec is the first entry: it was drafted with Claude Code from the source material listed in section 3.

---

## 13. Built for the 90-minute change round

Feedback will come as concrete change requests. The likely ones and what each costs in this design:

| Likely request | Where it lands | Effort |
|---|---|---|
| Add or rename a column in the export | One mapping file for ExcelJS | Minutes |
| Add a field to the AI output (for example a deadline or a risk level) | zod schema, prompt file, tree node row | 30 min; extra fields of a node verdict are stored as JSON so no migration |
| Assess by section instead of by article | Unit is a `RegNode` of any kind; change the selector in the workflow | 30 to 45 min |
| Another business unit in the check | Add it to the scope in the Organisation tab; the tree and the run already handle several units | Minutes plus run time for that unit |
| Another level in the tree (for example product line or site) | Node kinds are data; add the kind, one prompt and its place in the workflow | 60 to 90 min |
| A different regulation | Run the ingestion script; S1 states how the company falls under it as facts, whatever the regulation sorts companies by. Nothing is specific to the AI Act | 20 min plus run time |
| Different functions or processes | Edit in the Organisation tab or the seed file | Minutes |
| Change the wording or strictness of the assessment | Prompt files are versioned text, one per step | Minutes plus a re-run of sample articles |
| Another model or provider | `LLM_MODEL`, `LLM_MODEL_<STEP>` for one step, or one adapter file | Minutes to 30 min |
| Change the review flow (for example a second approver) | `ArticleReview` and the verify action | 45 to 60 min |

Supporting choices: seed and reset in one command; prompts as files, not strings in code; AI output stored as validated JSON; a five-article "sample run" mode so a prompt change can be checked in two minutes instead of an hour.

---

## 14. Decision log

| # | Decision | Alternatives considered | Why |
|---|---|---|---|
| D1 | Philips is the single tenant | Consultant view with several customers | The PDF sets a POC with Philips; settled in the group discussion |
| D2 | Unit of assessment is the article or annex | Requirement level; chapter level | R1 and the Excel; requirement level is the detailed assessment's job |
| D3 | Three verdicts including needs info | Yes/No only | R3: open questions must be recorded and routed |
| D4 | One AI step per layer (company, unit, function and process) | One prompt per article; one call per tree node | Reliability on a local model; outer layers stop work for inner ones; one call per node would be thousands |
| D5 | Company facts with IDs as the only allowed justification | Free-text profile in the prompt | Traceable reasoning; stale detection; guards against invented context |
| D6 | SOPs derived from processes, not chosen by the model | Model picks SOPs | The model has no SOP content at this stage |
| D7 | ~~Shared label space with distractors for functions and processes~~ Superseded by D23: independent taxonomy | | Your answer to Q4 |
| D8 | Excel physically outside every container; one reader; leak check; dev/held-out split | Trust and care | "No leak" should be checkable, not asserted |
| D9 | Ollama on the host, not in a container | Ollama container | No GPU access from containers on macOS or Windows |
| D10 | Full run prepared ahead; live calls for single articles | Full run live | 30 to 90 minutes does not fit a demo |
| D11 | Public structure from a prepared snapshot, extraction live | Live web research | Network independence; honest labelling in the UI |
| D12 | Persona switcher, no authentication | Login | Rough first version; shows the role change with no setup |
| D13 | Processes as a company-wide catalogue | Processes under each unit | The numbering in the Excel suggests a corporate framework |
| D14 | Web container serves a static build through nginx; dev override for hot reload | Vite dev server only | "Dockerize the UI" for the demo, fast loop for the change round |
| D15 | Traces in Postgres; Langfuse optional and off | Langfuse on | Local-only data story |
| D16 | AI re-runs never overwrite a human decision | Latest draft wins | Review work must not be lost |
| D17 | The check is a tree per article; what does not apply is greyed, not hidden; every node can be greyed, brought back or reverted by a person | Flat card with lists of functions and processes | Your requirement; shows the "why not" as well as the "why"; one interaction for every level |
| D18 | (Part A replaced by D33.) A company layer in front of the business units, in two parts: scope and roles once per regulation, then per article | Start at business unit; put company facts into every unit prompt | The first question in practice is "does this concern us at all"; roles decide most articles; one validated role profile instead of the same judgement repeated per article and unit |
| D19 | (Superseded by D34.) Role matching is a rule, not a model judgement | Let the model decide the unit layer alone | It is set logic; it is explainable; it removes calls; it catches model verdicts that contradict the role profile |
| D20 | Group functions are a node beside the business units | Only business units in the tree | Duties from the company's own use of a technology land on no business unit |
| D21 | (Superseded by D35.) The article check waits for a verified company check | Run everything in one go | A wrong role is the most expensive error to find later |

---

## 15. Assumptions

| # | Assumption |
|---|---|
| A1 | BU-X is the Diagnosis & Treatment segment (your answer): six business units that sell medical devices in the EU under the Philips name |
| A2 | BU-X's product lines, device classes, AI functions, owners, processes and SOP index are illustrative. Only the structure down to business unit and the public product-line names are real |
| A3 | Philips has a numbered, company-wide process framework and SOPs mapped to its processes |
| A4 | One responsible person per function per unit is enough to address tasks and notifications |
| A5 | Functions sit at unit level and serve all product lines of the unit |
| A6 | The "who to ask" column in 6.3 reflects a typical medtech organisation |
| A7 | The EU AI Act text is assessed as published (Regulation (EU) 2024/1689). Later amendments are not considered |
| A8 | REMATIQ's Detailed SOP Assessment can take a project definition of the shape seen in the recording. The exact import format is unknown |
| A9 | Authentication, SSO, multi-tenancy, audit-grade logging and blob storage are out of scope |
| A10 | The example Excel is a reference made by a competent team, not ground truth |
| A11 | English is the working language of the app and of the regulation text |
| A12 | The demo scope is the six business units of Diagnosis & Treatment and the group functions. One unit (Diagnostic X-ray) has no AI function in its illustrative facts and one (Image Guided Therapy Devices) lacks its device class, so the tree has something to grey out and something to ask |
| A13 | For these two regulations applicability is decided mostly by regulatory role. The system does not depend on that: the role is a fact (0.5), and where an article has no addressee (definitions, final provisions), the `nature` field carries the difference |
| A14 | Philips has group-level functions (for example Legal, People, IT, Patient Safety & Quality) that own company-wide duties. Their names are public; their processes here are illustrative |

---

## 16. Risks

| # | Risk | Mitigation |
|---|---|---|
| K1 | A local model is too slow or too weak for legal text | M0 spike first; saved run for the demo; adapter allows a hosted model as plan B |
| K2 | Memory pressure on the demo laptop (model, Docker, browser) | Smaller model option; Docker memory limit; close other apps; test on the actual demo machine |
| K3 | DBOS integration takes too long | Time-box to one hour; fallback queue with the same state model |
| K4 | EUR-Lex parsing edge cases (annex tables, nested points) | Store text per article as plain text; annexes as whole units; spot-check ten articles |
| K5 | Structured output drifts or fails validation | Schema-constrained output, retry, visible "failed" state with manual assessment |
| K6 | Low agreement with the Excel | Report it; use the disagreement list as workshop content; improve the profile, not the test fit |
| K7 | The organigram extraction looks impressive but adds facts nobody validated | Proposed and confirmed states; only confirmed facts reach the assessment |
| K8 | Scope creep before the onsite | P0 first and complete; P1 and P2 only afterwards |
| K9 | Community "uncensored" model on screen in a compliance demo | Pull a stock model (Q2) |

---

## 17. Open questions: answered

| # | Question | Your answer |
|---|---|---|
| Q1 | Which laptop runs the demo? | A Windows machine; it must also run on this Mac |
| Q2 | May I pull a stock model through Ollama? | Not yet. Mock first |
| Q3 | Which Philips unit plays BU-X? | Diagnosis & Treatment |
| Q4 | Vocabulary option A or B (section 8.3)? | None of the Excel's labels. The Excel is not based on Philips. Only its regulations are used |
| Q5 | Is the repository going to be public? | No |

Open now:

| # | Question | Why it matters |
|---|---|---|
| Q6 | Which model will stand behind the app on the day: a local one through Ollama on the Windows machine (which GPU and how much memory?), or an API? | It decides how long a full run takes and how much prompt work is needed before the demo |
| Q7 | Should the function-owner view (Anita, Juan) be built out, or is the RA lead's view enough for the demo? | It is the largest part of the plan that is not built |
