/**
 * Compares the app's verdicts with the customer's example Excel. Applicability only.
 *
 * What the number means, and what it does not:
 * - The Excel assesses a different company than the demo profile, with its own functions and processes.
 *   Agreement on "applicable / not applicable" is a plausibility check, not an accuracy figure.
 *   Functions and processes are not compared: the app uses its own taxonomy on purpose (spec section 8.3).
 * - With LLM_PROVIDER=mock the verdicts come from keyword heuristics. The figure then says how far heuristics
 *   get, which is the baseline a model has to beat.
 *
 * To keep the reference from steering the prompts, the articles are split in two. Disagreements are written
 * out only for the development split; for the held-out split the report shows totals and nothing else.
 * Nothing but totals is printed to the terminal.
 *
 * To compare a small and a large model on one step, set LLM_MODEL_<STEP> in .env, restart the API, check all
 * articles again and run this once per set-up: each writes its own report.
 *
 * Usage: pnpm eval [--regulation=eu-ai-act] [--api=http://localhost:3001/api]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadReference, REPO_ROOT } from "./reference";

const arg = (name: string, fallback: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=") ?? fallback;
const API = arg("api", process.env.API_URL ?? "http://localhost:3001/api");
const regulationId = arg("regulation", "eu-ai-act");

type V = "A" | "NA" | "other";
/** Maps the Excel's wording to a verdict. Anything that is neither a clear yes nor a clear no is "other". */
function referenceVerdict(raw: string): V {
  const t = raw.trim().toLowerCase();
  if (/^(n\/?a|na|no|not applicable|non[- ]applicable|not)\b/.test(t)) return "NA";
  if (/^(a|yes|applicable|partially|partly|in part)\b/.test(t)) return "A";
  return "other";
}
/** Deterministic split: about a third of the articles are for development, the rest are held out. */
const isDev = (label: string) => [...label].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 997, 7) % 3 === 0;

const get = async (path: string): Promise<any> => {
  const res = await fetch(`${API}${path}`);
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res.json();
};

const reference = await loadReference();
const meta = await get("/meta");
const toc = (await get(`/regulations/${regulationId}/toc`)) as Array<{ id: string; label: string; kind: string }>;
const status = (await get(`/regulations/${regulationId}/status`)) as {
  articles: Record<string, { letter: string; verified: boolean }>;
  run: { provider: string; model: string; mode: string } | null;
};
// The verdicts were produced by the latest run, so its model is the one to name: with a model setting per step
// it reads "large (branch_check: small)". The report file carries it in its name, so that two set-ups can be
// compared side by side instead of the second overwriting the first.
const provider = status.run?.provider ?? meta.provider;
const model = status.run?.model ?? meta.model;
const slug = provider === "mock" ? "mock" : `${provider}-${model}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const app = new Map(toc.filter((n) => n.kind === "article" || n.kind === "annex").map((n) => [n.label, status.articles[n.id]?.letter ?? "-"]));
type Row = { label: string; ref: V; app: string; dev: boolean };
const rows: Row[] = reference.filter((r) => app.has(r.label)).map((r) => ({ label: r.label, ref: referenceVerdict(r.verdictRaw), app: app.get(r.label)!, dev: isDev(r.label) }));

function tally(set: Row[]) {
  const comparable = set.filter((r) => r.ref !== "other" && (r.app === "A" || r.app === "NA"));
  const agree = comparable.filter((r) => r.ref === r.app).length;
  const cell = (ref: V, a: string) => comparable.filter((r) => r.ref === ref && r.app === a).length;
  return {
    rows: set.length, comparable: comparable.length, agree,
    pct: comparable.length ? Math.round((1000 * agree) / comparable.length) / 10 : 0,
    bothA: cell("A", "A"), bothNA: cell("NA", "NA"), refAappNA: cell("A", "NA"), refNAappA: cell("NA", "A"),
    appOpen: set.filter((r) => r.app === "?").length, appUnchecked: set.filter((r) => r.app === "-").length, refOther: set.filter((r) => r.ref === "other").length,
  };
}
const all = tally(rows), dev = tally(rows.filter((r) => r.dev)), held = tally(rows.filter((r) => !r.dev));
const table = (t: ReturnType<typeof tally>) =>
  `| | App: applicable | App: not applicable |\n|---|---|---|\n| Reference: applicable | ${t.bothA} | ${t.refAappNA} |\n| Reference: not applicable | ${t.refNAappA} | ${t.bothNA} |\n\nAgreement ${t.agree} of ${t.comparable} (${t.pct} %). Not compared: ${t.appOpen} open in the app, ${t.appUnchecked} unchecked, ${t.refOther} with another reference label.`;

const report = `# Comparison with the reference Excel: applicability

Regulation: ${regulationId}. Model of the latest run: ${provider} / ${model}${status.run?.mode === "stale" ? " (a partial re-check: articles it did not touch keep the verdict of an earlier run)" : ""}. Generated ${new Date().toISOString()}.

The reference assesses another company with another organisation. Read the figures as a plausibility check.
${provider === "mock" ? "The verdicts come from the mock provider (keyword heuristics): this is the baseline, not a model result.\n" : ""}
## All rows (${all.rows} matched of ${reference.length} in the reference)

${table(all)}

## Held-out split (totals only)

${table(held)}

## Development split

${table(dev)}

Disagreements in the development split (the only rows that may inform prompt work):

| Article | Reference | App |
|---|---|---|
${rows.filter((r) => r.dev && r.ref !== "other" && (r.app === "A" || r.app === "NA") && r.ref !== r.app).map((r) => `| ${r.label} | ${r.ref} | ${r.app} |`).join("\n") || "| none | | |"}
`;
const outDir = join(REPO_ROOT, "eval/out");
mkdirSync(outDir, { recursive: true });
const outFile = join(outDir, `comparison-${regulationId}-${slug}.md`);
writeFileSync(outFile, report);

console.log(`Model: ${provider} / ${model}`);
console.log(`Matched ${all.rows} of ${reference.length} reference rows.`);
console.log(`Agreement on applicability: ${all.agree} of ${all.comparable} (${all.pct} %)   [held-out ${held.pct} %, development ${dev.pct} %]`);
console.log(`Reference applicable / app not: ${all.refAappNA}.  Reference not / app applicable: ${all.refNAappA}.  Open in app: ${all.appOpen}.`);
console.log(`Report with the confusion tables: ${outFile}`);
