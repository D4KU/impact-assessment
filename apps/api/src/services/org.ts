import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { prisma } from "@hlia/db";
import { functionKey, slug } from "@hlia/shared";
import { env } from "../env";
import { runTask } from "../llm";
import { orgExtraction } from "../llm/prompts";
import { tagFact } from "../llm/providers/mock-knowledge";

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function nextFactId(): Promise<string> {
  const ids = (await prisma.fact.findMany({ select: { id: true } })).map((f) => Number(f.id.replace("F-", "")) || 0);
  return `F-${String(Math.max(0, ...ids) + 1).padStart(2, "0")}`;
}

/** An answer is tagged together with its question: "no" on its own carries nothing. */
const taggable = (statement: string, source: any) => (source?.type === "answer" ? `${source.question ?? ""} Answer: ${statement}` : statement);

export async function createFact(input: { unitId: string | null; regulationId?: string | null; statement: string; status: string; source: any }) {
  const regulationId = input.regulationId ?? null;
  return prisma.fact.create({
    data: { id: await nextFactId(), unitId: input.unitId, regulationId, statement: input.statement.trim(), tags: tagFact(taggable(input.statement, input.source), !!regulationId), status: input.status, source: input.source },
  });
}

/** A corrected fact is marked as set by a person, so a later model step does not replace it. */
export async function updateFact(id: string, statement: string, by: string) {
  if (!statement.trim()) throw new HttpError(400, "The statement is empty.");
  const old = await prisma.fact.findUnique({ where: { id } });
  if (!old) throw new HttpError(404, "Unknown fact");
  return prisma.fact.update({
    where: { id },
    data: { statement: statement.trim(), tags: tagFact(taggable(statement, old.source), !!old.regulationId), status: "confirmed", source: { ...(old.source as object), editedBy: by } },
  });
}

// ------------------------------------------------------------ read

export async function getOrg() {
  const [units, functions, processes, sops, facts, documents] = await Promise.all([
    prisma.orgUnit.findMany({ orderBy: { order: "asc" } }),
    prisma.orgFunction.findMany({ orderBy: { order: "asc" } }),
    prisma.process.findMany({ orderBy: { order: "asc" } }),
    prisma.sop.findMany({ orderBy: { id: "asc" } }),
    // facts about one regulation are read per regulation (services/scope.ts); the tab lists them in a group of their own
    prisma.fact.findMany({ where: { regulationId: null }, orderBy: { id: "asc" } }),
    prisma.document.findMany({ select: { id: true, name: true, uploadedBy: true, createdAt: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const pending =
    units.filter((u) => u.status === "proposed").length + functions.filter((f) => f.status === "proposed").length +
    processes.filter((p) => p.status === "proposed").length + sops.filter((s) => s.status === "proposed").length +
    facts.filter((f) => f.status === "proposed").length;
  return { units, functions, processes, sops, facts, documents, pending };
}

// ------------------------------------------------------------ public snapshot

export async function searchCompany(query: string) {
  const file = join(env.dataDir, "public");
  const snapshots = readdirSync(file).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join(file, f), "utf8")));
  const snap = snapshots.find((s) => s.match.some((m: string) => query.trim().toLowerCase().includes(m) || m.includes(query.trim().toLowerCase())));
  if (!query.trim() || !snap) throw new HttpError(404, `No public-research snapshot for "${query}". Snapshots exist for: ${snapshots.map((s) => s.company.name).join(", ")}.`);
  if (await prisma.orgUnit.count()) throw new HttpError(409, "An organisation is already loaded. Reset it first.");

  const src = (ref: string, confidence = "confirmed") => ({ type: "public", ref, asOf: snap.asOf, confidence });
  const rows: any[] = [];
  let order = 0;
  rows.push({ id: snap.company.id, parentId: null, kind: "company", name: snap.company.name, note: snap.company.note, source: src(snap.sources[0].ref), order: order++ });
  rows.push({ id: snap.group.id, parentId: snap.company.id, kind: "group", name: snap.group.name, note: snap.group.note, source: src(snap.group.ref), order: order++ });
  for (const seg of snap.segments) {
    rows.push({ id: seg.id, parentId: snap.company.id, kind: "segment", name: seg.name, note: seg.note ?? "", source: src(snap.sources[0].ref), order: order++ });
    for (const biz of seg.businesses) {
      rows.push({ id: biz.id, parentId: seg.id, kind: "business", name: biz.name, note: "", source: src(snap.sources[0].ref), order: order++ });
      for (const u of biz.units) {
        rows.push({ id: u.id, parentId: biz.id, kind: "unit", name: u.name, note: "", source: { ...src(snap.sources[0].ref), aliases: u.aliases ?? [] }, order: order++ });
        for (const pl of u.productLines ?? []) {
          rows.push({ id: `pl-${u.id}-${slug(pl).slice(0, 40)}`, parentId: u.id, kind: "product_line", name: pl, note: "", source: src(snap.sources[0].ref), order: order++ });
        }
      }
    }
  }
  await prisma.orgUnit.createMany({ data: rows });
  for (const f of snap.facts) {
    await createFact({ unitId: null, statement: f.statement, status: "confirmed", source: src(f.ref, f.confidence) });
  }
  return { company: snap.company.name, asOf: snap.asOf, units: rows.length, sources: snap.sources, note: snap.note };
}

// ------------------------------------------------------------ documents

export function demoDocs() {
  const dir = join(env.dataDir, "demo-docs");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".md")).sort().map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") }));
}

async function unitLookup() {
  const units = await prisma.orgUnit.findMany({ where: { kind: { in: ["unit", "group"] } } });
  const map = new Map<string, string>();
  for (const u of units) {
    map.set(u.name.toLowerCase(), u.id);
    for (const a of ((u.source as any)?.aliases ?? []) as string[]) map.set(a.toLowerCase(), u.id);
  }
  return { units, map };
}

/** S0: extract proposals from a document. Nothing proposed is used by a check until a person accepts it. */
export async function ingestDocument(name: string, text: string, by: string) {
  if (!(await prisma.orgUnit.count())) throw new HttpError(409, "Load the company structure first.");
  const doc = await prisma.document.create({ data: { name, text, uploadedBy: by } });
  const { units, map } = await unitLookup();
  const knownUnits = [...new Set([...units.map((u) => u.name), ...[...map.keys()]])];
  const result = await runTask(orgExtraction, { documentName: name, text, knownUnits });
  const src = (quote: string) => ({ type: "document", documentId: doc.id, ref: name, quote });
  const unitId = (n: string | null) => (n ? map.get(n.toLowerCase()) ?? null : null);
  const added = { productLines: 0, functions: 0, processes: 0, sops: 0, facts: 0 };
  let order = 1000 + (await prisma.orgUnit.count());

  for (const pl of result.productLines) {
    const uid = unitId(pl.unit);
    if (!uid) continue;
    const id = `pl-${uid}-${slug(pl.name).slice(0, 40)}`;
    if (await prisma.orgUnit.findUnique({ where: { id } })) continue;
    await prisma.orgUnit.create({ data: { id, parentId: uid, kind: "product_line", name: pl.name, note: pl.description, status: "proposed", source: src(pl.quote), order: order++ } });
    added.productLines++;
  }
  for (const f of result.functions) {
    const uid = unitId(f.unit);
    if (!uid) continue;
    const key = functionKey(f.name);
    if (await prisma.orgFunction.findUnique({ where: { unitId_key: { unitId: uid, key } } })) continue;
    await prisma.orgFunction.create({ data: { id: `fn-${uid}-${key}`, unitId: uid, key, name: f.name, ownerName: f.owner, status: "proposed", source: src(f.quote), order: order++ } });
    added.functions++;
  }
  for (const p of result.processes) {
    if (!p.code || (await prisma.process.findUnique({ where: { id: p.code } }))) continue;
    await prisma.process.create({ data: { id: p.code, name: p.name, group: p.group, description: p.description, ownerFunctionKey: functionKey(p.ownerFunction), status: "proposed", source: { ...src(p.quote), ownerFunction: p.ownerFunction }, order: order++ } });
    added.processes++;
  }
  for (const s of result.sops) {
    if (!s.code || (await prisma.sop.findUnique({ where: { id: s.code } }))) continue;
    await prisma.sop.create({ data: { id: s.code, title: s.title, processId: s.processCode, status: "proposed", source: src(s.quote) } });
    added.sops++;
  }
  for (const f of result.facts) {
    const uid = f.unit ? unitId(f.unit) : null;
    if (f.unit && !uid) continue;
    if (await prisma.fact.findFirst({ where: { statement: f.statement.trim() } })) continue;
    await createFact({ unitId: uid, statement: f.statement, status: "proposed", source: src(f.quote) });
    added.facts++;
  }
  return { documentId: doc.id, added };
}

// ------------------------------------------------------------ review of proposals

type Kind = "unit" | "function" | "process" | "sop" | "fact";
const table = (kind: Kind): any => ({ unit: prisma.orgUnit, function: prisma.orgFunction, process: prisma.process, sop: prisma.sop, fact: prisma.fact })[kind];

export async function reviewProposal(kind: Kind, id: string, action: "accept" | "reject") {
  const t = table(kind);
  if (!t) throw new HttpError(400, `Unknown kind ${kind}`);
  if (action === "accept") await t.update({ where: { id }, data: { status: "confirmed" } });
  else await t.delete({ where: { id } });
}

export async function acceptAll() {
  for (const kind of ["unit", "function", "process", "sop", "fact"] as Kind[]) {
    await table(kind).updateMany({ where: { status: "proposed" }, data: { status: "confirmed" } });
  }
}

// ------------------------------------------------------------ scope, readiness, reset

/** Puts a unit, or every unit under a segment or business, in or out of the assessment scope. */
export async function setScope(nodeId: string, inScope: boolean) {
  const all = await prisma.orgUnit.findMany();
  const ids = new Set<string>();
  const walk = (id: string) => {
    const node = all.find((u) => u.id === id);
    if (!node) return;
    if (node.kind === "unit") ids.add(id);
    all.filter((u) => u.parentId === id && u.kind !== "product_line").forEach((c) => walk(c.id));
  };
  walk(nodeId);
  await prisma.orgUnit.updateMany({ where: { id: { in: [...ids] } }, data: { inScope } });
  return ids.size;
}

/**
 * There is no lock on the organisation. A check reads it as it stands, and a fact that changes later marks
 * the verdicts that rest on it. What a check does need: no proposal left unread, and something to assess.
 */
export async function assertReady() {
  const org = await getOrg();
  if (org.pending) throw new HttpError(409, `${org.pending} proposals from documents are still open. Accept or reject them in the Organisation tab first.`);
  if (!org.units.some((u) => u.kind === "unit" && u.inScope)) throw new HttpError(409, "No business unit is in scope. Tick at least one in the Organisation tab.");
}

export async function resetAll() {
  await prisma.$transaction([
    prisma.nodeVerdict.deleteMany(), prisma.articleReview.deleteMany(), prisma.run.deleteMany(), prisma.scopeCheck.deleteMany(),
    prisma.llmCall.deleteMany(),
    prisma.fact.deleteMany(), prisma.sop.deleteMany(), prisma.process.deleteMany(), prisma.orgFunction.deleteMany(),
    prisma.document.deleteMany(), prisma.orgUnit.deleteMany(),
  ]);
}
