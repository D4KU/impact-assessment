import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { prisma } from "@hlia/db";
import { functionKey, slug } from "@hlia/shared";
import { env } from "../env";
import { runTask } from "../llm";
import { orgExtraction, structureExtraction } from "../llm/prompts";
import { tagFact } from "../llm/providers/mock-knowledge";
import { isAnswerDocument, parseAnswerDocument } from "./answers-import";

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
  return { units, functions, processes, sops, facts, documents: documents.filter((d) => !hiddenDocuments.has(d.id)), pending };
}

// ------------------------------------------------------------ company structure (the first step)

export function demoStructure() {
  const dir = join(env.dataDir, "demo-structure");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".md")).sort().map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") }));
}

export type DemoKind = "structure" | "document";

/**
 * Entries a person removed from the lists in this run of the app. Nothing is deleted: the lists come back as they
 * were after a restart, and anything read from a document stays in the organisation the whole time.
 */
const hiddenSamples = { structure: new Set<string>(), document: new Set<string>() };
const hiddenDocuments = new Set<string>();

/** The sample structure files a person has not removed from the list yet. */
export function availableStructure() {
  return demoStructure().filter((d) => !hiddenSamples.structure.has(d.name));
}

/** Hides a sample entry until the app restarts. The file and anything read from it stay untouched. */
export function removeDemoFile(kind: DemoKind, name: string) {
  const files = kind === "structure" ? demoStructure() : demoDocs();
  if (!files.some((d) => d.name === name)) throw new HttpError(404, "Unknown sample file");
  hiddenSamples[kind].add(name);
}

/**
 * S0, first step: read the company structure file. Everything it states arrives as a proposal, like what internal
 * documents add, and is used by a check only after a person accepts it. Internal documents can be read at once:
 * they refer to the business units it creates by name.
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
    rows.push({ source: src, status: "proposed", ...row, order: order++ });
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
    if (f.statement.trim()) await createFact({ unitId: null, statement: f.statement, status: "proposed", source: src });
  }
  return { company, source: src.ref, nodes: rows.length, facts: r.facts.filter((f) => f.statement.trim()).length };
}

// ------------------------------------------------------------ documents

export function demoDocs() {
  const dir = join(env.dataDir, "demo-docs");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".md")).sort().map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") }));
}

/** The sample documents a person has not removed from the list yet. */
export function availableDocs() {
  return demoDocs().filter((d) => !hiddenSamples.document.has(d.name));
}

/** Hides an imported document from the list until the app restarts. Its proposals, facts and source are untouched. */
export async function removeDocument(id: string) {
  const doc = await prisma.document.findUnique({ where: { id } });
  if (!doc) throw new HttpError(404, "Unknown document");
  hiddenDocuments.add(id);
  // an imported sample must not reappear as "not imported" through the sample list during the same run
  if (demoDocs().some((d) => d.name === doc.name)) hiddenSamples.document.add(doc.name);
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

/**
 * S0 for the export of answered questions (services/answers-import.ts): no model, so nothing is reworded, filed under
 * another unit or dropped. Each bullet becomes a fact of the same kind a typed answer is, with its question in the source,
 * so the questions count as answered. It stays a proposal until a person accepts it, like everything a document adds.
 * All or nothing: a line that cannot be placed, or that contradicts an answer already given, stops the import
 * before anything is written.
 */
async function importAnswers(name: string, text: string, by: string) {
  const { items, problems } = parseAnswerDocument(text);
  if (!items.length && !problems.length) problems.push(`No answers found. Each one is a bullet like "- Question? Answer: Yes." under a "## Unit" heading.`);

  const { map } = await unitLookup();
  const company = await prisma.orgUnit.findFirst({ where: { kind: "company" } });
  const companyNames = new Set("company level|company".split("|").concat(company ? [company.name.toLowerCase()] : []));

  /** an answer already given, by unit and question */
  const given = new Map<string, string>();
  for (const f of await prisma.fact.findMany()) {
    const src = f.source as { type?: string; question?: string } | null;
    if (src?.type === "answer" && src.question) given.set(`${f.unitId ?? ""}|${src.question}`, f.statement);
  }
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

  const toAdd: Array<{ unitId: string | null; question: string; answer: string }> = [];
  let duplicates = 0;
  for (const item of items) {
    const key = item.section.toLowerCase();
    const unitId = companyNames.has(key) ? null : map.get(key);
    if (unitId === undefined) {
      problems.push(`Line ${item.line}: "${item.section}" is neither the company level nor a unit of this organisation.`);
      continue;
    }
    const id = `${unitId ?? ""}|${item.question}`;
    const before = given.get(id);
    if (before === undefined) {
      given.set(id, item.answer);
      toAdd.push({ unitId, question: item.question, answer: item.answer });
    } else if (same(before, item.answer)) duplicates++;
    else problems.push(`Line ${item.line}: "${item.question.slice(0, 60)}..." is already answered "${before}" for this unit, and this document says "${item.answer}". Settle that in the Organisation tab first.`);
  }
  if (problems.length) {
    const shown = problems.slice(0, 5).join(" ");
    throw new HttpError(400, `Nothing was imported. ${shown}${problems.length > 5 ? ` (and ${problems.length - 5} more)` : ""}`);
  }

  const doc = await prisma.document.create({ data: { name, text, uploadedBy: by } });
  for (const a of toAdd) {
    await createFact({
      unitId: a.unitId, statement: a.answer, status: "proposed",
      source: { type: "answer", question: a.question, by, at: new Date().toISOString(), documentId: doc.id, ref: name },
    });
  }
  return { documentId: doc.id, added: { productLines: 0, functions: 0, processes: 0, sops: 0, facts: toAdd.length }, duplicates };
}

/** S0: extract proposals from a document. Nothing proposed is used by a check until a person accepts it. */
export async function ingestDocument(name: string, text: string, by: string) {
  if (!(await prisma.orgUnit.count())) throw new HttpError(409, "Load the company structure first.");
  if (isAnswerDocument(text)) return importAnswers(name, text, by);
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
  else if (kind === "unit") await rejectUnit(id);
  else await t.delete({ where: { id } });
}

/** Rejecting a node of the structure takes everything below it, and the functions and facts kept on those nodes. */
async function rejectUnit(id: string) {
  const all = await prisma.orgUnit.findMany({ select: { id: true, parentId: true, kind: true } });
  const node = all.find((u) => u.id === id);
  if (!node) throw new HttpError(404, "Unknown proposal");
  if (node.kind === "company" || node.kind === "group") throw new HttpError(400, "The company and its group node cannot be rejected. Reset the organisation instead.");
  const ids = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const u of all) if (u.parentId && ids.has(u.parentId) && !ids.has(u.id)) { ids.add(u.id); grew = true; }
  }
  const list = [...ids];
  await prisma.$transaction([
    prisma.orgFunction.deleteMany({ where: { unitId: { in: list } } }),
    prisma.fact.deleteMany({ where: { unitId: { in: list } } }),
    prisma.orgUnit.deleteMany({ where: { id: { in: list } } }),
  ]);
}

/**
 * A person corrects a proposal before accepting it. The proposal stays a proposal: editing is not approving.
 * Codes (process and SOP ids) and row ids stay as they are; everything a person reads can change.
 */
export async function editProposal(kind: Kind, id: string, input: Record<string, unknown>, by: string) {
  const t = table(kind);
  if (!t) throw new HttpError(400, `Unknown kind ${kind}`);
  const row = await t.findUnique({ where: { id } });
  if (!row) throw new HttpError(404, "Unknown proposal");
  if (row.status !== "proposed") throw new HttpError(409, "Only a proposal that has not been accepted yet can be edited here.");
  const text = (field: string) => (typeof input[field] === "string" ? (input[field] as string).trim() : undefined);
  const need = (field: string) => {
    const v = text(field);
    if (!v) throw new HttpError(400, `${field} must not be empty.`);
    return v;
  };
  const source = { ...(row.source as object), editedBy: by };

  switch (kind) {
    case "unit": {
      const aliases = Array.isArray(input.aliases) ? input.aliases.map((a) => String(a).trim()).filter(Boolean) : null;
      return prisma.orgUnit.update({
        where: { id },
        data: { name: need("name"), note: text("note") ?? row.note, source: row.kind === "unit" && aliases ? { ...source, aliases } : source },
      });
    }
    case "function": {
      const name = need("name"), key = functionKey(name);
      if (key !== row.key && (await prisma.orgFunction.findUnique({ where: { unitId_key: { unitId: row.unitId, key } } })))
        throw new HttpError(409, `This unit already has a function of this kind (${key}).`);
      return prisma.orgFunction.update({ where: { id }, data: { name, key, ownerName: text("ownerName") ?? row.ownerName, source } });
    }
    case "process": {
      const ownerFunction = need("ownerFunction");
      return prisma.process.update({
        where: { id },
        data: {
          name: need("name"), group: text("group") ?? row.group, description: text("description") ?? row.description,
          ownerFunctionKey: functionKey(ownerFunction), source: { ...source, ownerFunction },
        },
      });
    }
    case "sop": {
      const processId = need("processId");
      if (!(await prisma.process.findUnique({ where: { id: processId } }))) throw new HttpError(400, `There is no process ${processId}.`);
      return prisma.sop.update({ where: { id }, data: { title: need("title"), processId, source } });
    }
    case "fact": {
      const statement = need("statement");
      return prisma.fact.update({ where: { id }, data: { statement, tags: tagFact(taggable(statement, row.source), !!row.regulationId), source } });
    }
  }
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
  if (org.pending) throw new HttpError(409, `${org.pending} proposals are still open. Accept or reject them in the Organisation tab first.`);
  if (!org.units.some((u) => u.kind === "unit" && u.inScope)) throw new HttpError(409, "No business unit is in scope. Tick at least one in the Organisation tab.");
}

export async function resetAll() {
  hiddenSamples.structure.clear();
  hiddenSamples.document.clear();
  hiddenDocuments.clear();
  await prisma.$transaction([
    prisma.nodeVerdict.deleteMany(), prisma.articleReview.deleteMany(), prisma.verdictText.deleteMany(), prisma.run.deleteMany(), prisma.scopeCheck.deleteMany(),
    prisma.llmCall.deleteMany(),
    prisma.fact.deleteMany(), prisma.sop.deleteMany(), prisma.process.deleteMany(), prisma.orgFunction.deleteMany(),
    prisma.document.deleteMany(), prisma.orgUnit.deleteMany(),
  ]);
}
