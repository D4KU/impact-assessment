/**
 * Checks what `pnpm smoke` expects after demo:prepare has run on the mock provider:
 *   - the run covered every article and annex and finished without an error,
 *   - no model call failed schema validation,
 *   - every article has a verdict,
 *   - every article's verdict letter is the one recorded in scripts/smoke-baseline.json.
 *
 * Not meant to be started by hand: `pnpm smoke` sets up the throwaway database it must run against.
 * SMOKE_UPDATE=1 (`pnpm smoke --update`) records the current letters as the new baseline instead of comparing.
 * The baseline holds this app's own verdicts only, nothing from the reference Excel.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prisma } from "@hlia/db";
import { REPO_ROOT } from "./env";
import { getProvider } from "./llm";
import { loadContext } from "./services/context";
import { latestRun } from "./services/run";
import { regulationStatus } from "./services/tree";

const regulationId = "eu-ai-act";
const baselineFile = join(REPO_ROOT, "scripts/smoke-baseline.json");
const update = process.env.SMOKE_UPDATE === "1";

type Baseline = { regulation: string; counts: Record<string, number>; letters: Record<string, string> };

const problems: string[] = [];
const expectThat = (ok: boolean, message: string) => { if (!ok) problems.push(message); };

async function main() {
  const provider = getProvider();
  expectThat(provider.name === "mock", `the provider is "${provider.name}"; the smoke test needs the mock, which is deterministic`);

  const ctx = await loadContext(regulationId);
  const total = ctx.assessable.length;
  expectThat(total > 0, "the regulation has no articles: was the database seeded?");

  const run = await latestRun(regulationId);
  expectThat(!!run, "no run was recorded");
  if (run) {
    expectThat(run.status === "done", `the run ended as "${run.status}", not "done"`);
    expectThat(!run.error, `the run recorded an error: ${run.error}`);
    expectThat(run.done === total && run.total === total, `the run checked ${run.done} of ${run.total} articles, and the regulation has ${total}`);
  }

  const failed = await prisma.llmCall.count({ where: { ok: false } });
  expectThat(failed === 0, `${failed} model call(s) failed schema validation or threw: see the LlmCall table, ok = false`);

  const status = await regulationStatus(ctx);
  const letters: Record<string, string> = {};
  for (const n of ctx.assessable) letters[n.label] = status.articles[n.id]?.letter ?? "-";
  const unchecked = Object.entries(letters).filter(([, l]) => l === "-").map(([label]) => label);
  expectThat(unchecked.length === 0, `${unchecked.length} article(s) have no verdict: ${unchecked.slice(0, 8).join(", ")}${unchecked.length > 8 ? ", ..." : ""}`);

  const counts = { ...status.counts } as Record<string, number>;
  console.log(`Run: ${run?.status} ${run?.done}/${run?.total}. Letters: ${JSON.stringify(counts)}. Model calls: ${await prisma.llmCall.count()} (${failed} failed).`);

  if (update) {
    if (problems.length) throw new Error(`not recording a baseline while other checks fail:\n  - ${problems.join("\n  - ")}`);
    const baseline: Baseline = { regulation: regulationId, counts, letters };
    writeFileSync(baselineFile, JSON.stringify(baseline, null, 1) + "\n");
    console.log(`Baseline recorded: ${Object.keys(letters).length} articles in ${baselineFile}`);
    return;
  }

  if (!existsSync(baselineFile)) {
    problems.push("there is no baseline yet: run `pnpm smoke --update` once, on a state you trust, and commit scripts/smoke-baseline.json");
  } else {
    const baseline = JSON.parse(readFileSync(baselineFile, "utf8")) as Baseline;
    const changed = Object.keys({ ...baseline.letters, ...letters })
      .filter((label) => baseline.letters[label] !== letters[label])
      .map((label) => `${label}: ${baseline.letters[label] ?? "(not in baseline)"} -> ${letters[label] ?? "(missing now)"}`);
    if (changed.length) {
      problems.push(
        `${changed.length} verdict(s) differ from scripts/smoke-baseline.json:\n      ${changed.slice(0, 25).join("\n      ")}${changed.length > 25 ? `\n      ... and ${changed.length - 25} more` : ""}\n` +
        "    If the change is intended (a prompt, the mock or the data changed on purpose), run `pnpm smoke --update` and commit the new baseline.",
      );
    }
  }
}

main()
  .catch((e) => { problems.push(e instanceof Error ? e.message : String(e)); })
  .finally(async () => {
    await prisma.$disconnect();
    if (problems.length) {
      console.error(`\nSMOKE TEST FAILED\n  - ${problems.join("\n  - ")}`);
      process.exitCode = 1;
    } else {
      console.log(update ? "" : "Smoke assertions passed.");
    }
  });
