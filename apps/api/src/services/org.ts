import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { prisma } from "@hlia/db";
import { functionKey, slug } from "@hlia/shared";
import { env } from "../env";
import { runTask } from "../llm";
import { orgExtraction, structureExtraction } from "../llm/prompts";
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

// ------------------------------------------------------------ company structure (the first step)

export function demoStructure() {
  const dir = join(env.dataDir, "demo-structure");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".md")).sort().map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") }));
}

/**
 * S0, first step: read the company structure file. Everything it states is confirmed, because choosing the file is
 * the decision. Internal documents come after it and refer to the business units it creates by name.
 */
export async function ingestStructure(name: string, text: string) {
  if (await prisma.orgUnit.count()) throw new HttpError(409, "An organisation is already loaded. Reset it first.");
  const r = await runTask(structureExtraction, { documentName: name, text });
  const company = r.company.name.trim();
  if (!company) throw new HttpError(400, "No company found in this file. It needs a table with the columns Level, Name and Note, and a row with the level Company.");

  const src = { type: "document", ref: r.source.trim() || name };
  const rows: any[] = [];
  const seen = new Set<string>();
  let order = 0;
  const add = (row: any) => {
    if (seen.has(row.id)) return false;
    seen.add(row.id);
    rows.push({ source: src, status: "confirmed", ...row, order: order++ });
    return true;
  };
  const segId = (s: string) => `seg-${slug(s)}`;
  const bizId = (s: string, b: string) => `biz-${slug(s)}-${slug(b)}`;
  const companyId = slug(company);

  add({ id: companyId, parentId: null, kind: "company", name: company, note: r.company.note });
  add({ id: "group", parentId: companyId, kind: "group", name: r.group?.name.trim() || "Group functions", note: r.group?.note ?? "" });
  const ensureSegment = (n: string, note = "") => add({ id: segId(n), parentId: companyId, kind: "segment", name: n, note });
  const ensureBusiness = (segment: string, n: string) => {
    ensureSegment(segment);
    add({ id: bizId(segment, n), parentId: segId(segment), kind: "business", name: n, note: "" });
  };

  for (const s of r.segments) ensureSegment(s.name.trim(), s.note);
  for (const b of r.businesses) ensureBusiness(b.segment.trim(), b.name.trim());
  for (const u of r.units) {
    const segment = u.segment.trim(), business = u.business.trim();
    ensureBusiness(segment, business);
    const id = `bu-${slug(u.name)}`;
    if (!add({ id, parentId: bizId(segment, business), kind: "unit", name: u.name.trim(), note: "", source: { ...src, aliases: u.aliases } })) continue;
    for (const pl of u.productLines) add({ id: `pl-${id}-${slug(pl).slice(0, 40)}`, parentId: id, kind: "product_line", name: pl, note: "" });
  }
  await prisma.orgUnit.createMany({ data: rows });
  for (const f of r.facts) {
    if (f.statement.trim()) await createFact({ unitId: null, statement: f.statement, status: "confirmed", source: src });
  }
  return { company, source: src.ref, nodes: rows.length, facts: r.facts.filter((f) => f.statement.trim()).length };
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
