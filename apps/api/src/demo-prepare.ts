/**
 * Brings the database into the state the demo starts from, through the same services the UI calls:
 *   company structure > demo documents > accept proposals > scope > regulation facts > article run.
 * Usage: pnpm demo:prepare [--until=org|company|run] [--regulation=eu-ai-act] [--scope="Diagnosis & Treatment"]
 * --scope names a segment, business or unit (or gives its id).
 */
import { prisma } from "@hlia/db";
import { getProvider } from "./llm";
import * as org from "./services/org";
import { deriveRegulationFacts } from "./services/scope";
import { runToCompletion } from "./services/run";
import { loadContext } from "./services/context";
import { regulationStatus } from "./services/tree";

const arg = (name: string, fallback: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;
const until = arg("until", "run");
const regulationId = arg("regulation", "eu-ai-act");
const scope = arg("scope", "Diagnosis & Treatment");
const by = "David";

async function main() {
  const p = getProvider();
  console.log(`Model provider: ${p.name} / ${p.model}`);
  if (!(await prisma.regulation.count())) throw new Error("No regulations in the database. Run `pnpm db:seed` first.");

  await org.resetAll();
  const [structure] = org.demoStructure();
  if (!structure) throw new Error("No company structure file in data/demo-structure.");
  const found = await org.ingestStructure(structure.name, structure.text);
  console.log(`1  Company structure read from ${structure.name} (${found.source}): ${found.nodes} nodes, ${found.facts} facts`);

  for (const doc of org.demoDocs()) {
    const r = await org.ingestDocument(doc.name, doc.text, by);
    console.log(`2  ${doc.name}: ${Object.entries(r.added).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(", ") || "nothing new"}`);
  }
  await org.acceptAll();
  const target = await prisma.orgUnit.findFirst({ where: { OR: [{ id: scope }, { name: scope }] } });
  if (!target) throw new Error(`No segment, business or unit called "${scope}".`);
  const n = await org.setScope(target.id, true);
  console.log(`3  Proposals accepted, ${n} business units in scope`);
  if (until === "org") return;

  const scoped = await deriveRegulationFacts(regulationId, by);
  console.log(`4  How the company falls under the regulation: ${scoped!.facts.length} facts`);
  for (const f of scoped!.facts) console.log(`     ${f.id}  ${f.statement}`);
  if (until === "company") return;

  const started = Date.now();
  const run = await runToCompletion(regulationId, by);
  const status = await regulationStatus(await loadContext(regulationId));
  console.log(`5  Article run ${run?.status} in ${Math.round((Date.now() - started) / 1000)} s: ${JSON.stringify(status.counts)}`);
  // a re-run asks only for what it has no stored answer for (D55 reuse), so count this run's calls
  const calls = await prisma.llmCall.count({ where: { createdAt: { gte: new Date(started) } } });
  console.log(`   Model calls: ${calls} this run (${await prisma.llmCall.count()} all time)`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
