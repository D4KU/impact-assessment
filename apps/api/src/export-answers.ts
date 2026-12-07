/**
 * Writes the answers given to open questions as a Markdown document that can be uploaded again as an
 * internal document. The next run then reads them as company facts instead of asking the same questions,
 * which is useful after a reset or on a fresh database.
 *
 *   pnpm export:answers                          write data/exports/open-question-answers.md
 *   pnpm export:answers --out <path>             write somewhere else
 *   pnpm export:answers --regulation eu-ai-act   only the answers about that regulation
 *
 * The document uses "### Facts: <unit>" headings, the same shape as the sample documents, so both the
 * real model and the mock parser attach every statement to the right business unit. An answer is written
 * together with its question ("...? Answer: yes"), because an answer alone does not carry its meaning.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { prisma } from "@hlia/db";
import { env } from "./env";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const outFile = resolve(arg("out") ?? join(env.dataDir, "exports", "open-question-answers.md"));
const regulationId = arg("regulation") ?? null;

const facts = await prisma.fact.findMany({
  where: {
    source: { path: ["type"], equals: "answer" },
    ...(regulationId ? { regulationId } : {}),
  },
  orderBy: { id: "asc" },
});

if (!facts.length) {
  console.error(
    "No answered questions in the database. Answer a question first, or point DATABASE_URL at the database that holds them.",
  );
  process.exit(1);
}

const units = await prisma.orgUnit.findMany({ select: { id: true, name: true, kind: true } });
const unitById = new Map(units.map((u) => [u.id, u]));
const company = units.find((u) => u.kind === "company");
const companyName = company?.name ?? "Company";

type Item = { id: string; statement: string };
const byUnit = new Map<string | null, Item[]>();
for (const f of facts) {
  const source = f.source as { question?: string } | null;
  const question = (source?.question ?? "").trim();
  const answer = f.statement.trim();
  const statement = question ? `${question} Answer: ${answer}` : answer;
  if (!statement) continue;
  const key = f.unitId ?? null;
  const items = byUnit.get(key) ?? [];
  if (!items.some((i) => i.statement === statement)) items.push({ id: f.id, statement });
  byUnit.set(key, items);
}

/** Company first, then the group, then the business units by name. */
function orderOf(unitId: string | null): [number, string] {
  if (!unitId) return [0, companyName];
  const unit = unitById.get(unitId);
  if (!unit) return [3, unitId];
  if (unit.kind === "group") return [1, unit.name];
  return [2, unit.name];
}

function titleOf(unitId: string | null): string {
  if (!unitId) return companyName;
  return unitById.get(unitId)?.name ?? unitId;
}

/** The mock parser maps "Facts: Company" to the whole company; unit names must match exactly. */
function headingOf(unitId: string | null): string {
  return unitId ? titleOf(unitId) : "Company";
}

const sections = [...byUnit.entries()].sort((a, b) => {
  const [ao, an] = orderOf(a[0]);
  const [bo, bn] = orderOf(b[0]);
  return ao - bo || an.localeCompare(bn);
});

const date = new Date().toISOString().slice(0, 10);
const lines: string[] = [
  "# Answers to open questions",
  "",
  `> Generated from the assessment on ${date}: ${facts.length} answers across ${sections.length} ${sections.length === 1 ? "section" : "sections"}.`,
  "> Each bullet is one established company fact. The question is kept with its answer so the statement is complete.",
  "",
];

for (const [unitId, items] of sections) {
  const title = titleOf(unitId);
  lines.push(unitId ? `## ${title}` : `## Company level`, "", `### Facts: ${headingOf(unitId)}`, "");
  for (const item of items) lines.push(`- ${item.statement}`);
  lines.push("");
}

mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, lines.join("\n"), "utf8");
console.log(`Wrote ${facts.length} answers to ${outFile}`);
console.log(`Sections: ${sections.map(([id, items]) => `${titleOf(id)} (${items.length})`).join(", ")}`);

await prisma.$disconnect();
