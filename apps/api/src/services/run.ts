/**
 * Run engine: checks the articles of a regulation one after another, in the background.
 * State lives in Postgres (Run.done, one NodeVerdict row per result), so a run survives a restart of the API
 * and can be paused and resumed. This is the part DBOS would take over in production (spec D12).
 */
import { prisma } from "@hlia/db";
import type { RegNode } from "@hlia/db";
import { env } from "../env";
import { CHECK_TASKS, getProvider, modelLabel } from "../llm";
import { assessArticle } from "./assess";
import { loadContext, type Ctx } from "./context";
import { assertReady, HttpError } from "./org";
import { deriveRegulationFacts, getScope } from "./scope";
import { editedArticles } from "./verdict-text";

const loops = new Set<string>();

/**
 * The articles a run checks. Articles whose latest verdict text a person wrote are left out: re-checking them is a
 * deliberate step on the article itself, and its result waits as a proposal (services/verdict-text.ts).
 */
async function targetsOf(ctx: Ctx, mode: string, done: number): Promise<RegNode[]> {
  const edited = await editedArticles(ctx.regulation.id);
  const open = ctx.assessable.filter((n) => !edited.has(n.id));
  if (mode !== "stale") return open.slice(done);
  const rows = await prisma.nodeVerdict.findMany({ where: { regulationId: ctx.regulation.id }, select: { regNodeId: true, stale: true } });
  const has = new Set(rows.map((r) => r.regNodeId));
  const stale = new Set(rows.filter((r) => r.stale).map((r) => r.regNodeId));
  return open.filter((n) => stale.has(n.id) || !has.has(n.id));
}

export async function latestRun(regulationId: string) {
  return prisma.run.findFirst({ where: { regulationId }, orderBy: { startedAt: "desc" } });
}

/**
 * Starting a run is the sign-off on the facts it rests on: there is no lock and no separate confirmation step.
 * If the company facts changed since the regulation facts were derived, they are derived again first, so a
 * person never has to remember to do that. Statements that come out the same keep their id.
 */
export async function startRun(regulationId: string, mode: "all" | "stale", by = "") {
  await assertReady();
  if (await prisma.run.findFirst({ where: { regulationId, status: { in: ["running", "paused"] } } })) throw new HttpError(409, "A run is already in progress.");
  const scope = await getScope(regulationId);
  const derive = !scope || scope.outdated;
  if (derive) await deriveRegulationFacts(regulationId, by);
  const ctx = await loadContext(regulationId);
  const targets = await targetsOf(ctx, mode, 0);
  // the facts were read again and say the same as before: nothing rests on anything new
  if (!targets.length && derive) return null;
  if (!targets.length) throw new HttpError(409, "Nothing to check: every article is up to date, apart from any whose verdict a person edited. Re-check those one by one in the Overview tab.");
  const p = getProvider();
  const run = await prisma.run.create({
    data: { regulationId, status: "running", mode, total: targets.length, provider: p.name, model: modelLabel(CHECK_TASKS), startedBy: by },
  });
  void loop(run.id);
  return run;
}

export async function pauseRun(runId: string) {
  return prisma.run.update({ where: { id: runId }, data: { status: "paused" } });
}

export async function resumeRun(runId: string) {
  const run = await prisma.run.update({ where: { id: runId }, data: { status: "running" } });
  void loop(runId);
  return run;
}

export async function cancelRun(runId: string) {
  return prisma.run.update({ where: { id: runId }, data: { status: "done", finishedAt: new Date(), error: "Stopped by a user." } });
}

/** Runs still marked as running when the API starts were interrupted; pick them up again. */
export async function resumeInterruptedRuns() {
  const runs = await prisma.run.findMany({ where: { status: "running" } });
  for (const r of runs) void loop(r.id);
  return runs.length;
}

async function loop(runId: string) {
  if (loops.has(runId)) return;
  loops.add(runId);
  try {
    const run = await prisma.run.findUnique({ where: { id: runId } });
    if (!run || run.status !== "running") return;
    const ctx = await loadContext(run.regulationId);
    const targets = await targetsOf(ctx, run.mode, run.done);
    let next = 0;
    const worker = async () => {
      for (;;) {
        const cur = await prisma.run.findUnique({ where: { id: runId }, select: { status: true } });
        if (cur?.status !== "running") return;
        const node = targets[next++];
        if (!node) return;
        try {
          // Facts may have changed since the run started (an answer becomes one): read them per article,
          // so the rest of the run works from the answer instead of the snapshot it started with.
          await assessArticle(await loadContext(run.regulationId), node);
        } catch (e) {
          // one failed article must not stop the run; it stays visible as unchecked with the error
          const msg = e instanceof Error ? e.message : String(e);
          await prisma.nodeVerdict.upsert({
            where: { regNodeId_key: { regNodeId: node.id, key: "company" } },
            create: { regulationId: run.regulationId, regNodeId: node.id, key: "company", layer: "company", aiState: "unchecked", aiReason: `Check failed: ${msg}` },
            update: { aiState: "unchecked", aiReason: `Check failed: ${msg}`, stale: false },
          });
          await prisma.run.update({ where: { id: runId }, data: { error: `${node.label}: ${msg}` } });
        }
        await prisma.run.update({ where: { id: runId }, data: { done: { increment: 1 } } });
      }
    };
    await Promise.all(Array.from({ length: env.runConcurrency }, worker));
    const cur = await prisma.run.findUnique({ where: { id: runId } });
    if (cur?.status === "running") await prisma.run.update({ where: { id: runId }, data: { status: "done", finishedAt: new Date() } });
  } catch (e) {
    await prisma.run.update({ where: { id: runId }, data: { status: "failed", error: e instanceof Error ? e.message : String(e), finishedAt: new Date() } }).catch(() => undefined);
  } finally {
    loops.delete(runId);
  }
}

/** Used by the demo preparation script: start a run and wait for it. */
export async function runToCompletion(regulationId: string, by = "") {
  const run = await startRun(regulationId, "all", by);
  if (!run) return null;
  for (;;) {
    await new Promise((r) => setTimeout(r, 500));
    const cur = await prisma.run.findUnique({ where: { id: run.id } });
    if (!cur || cur.status !== "running") return cur;
  }
}
