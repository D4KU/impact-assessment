import { prisma } from "@hlia/db";
import type { RegNode } from "@hlia/db";
import { questionKey } from "@hlia/shared";
import type { ArticleIn, FactIn } from "../llm/types";
import { HttpError } from "./org";

/** Everything a check needs about the organisation and the regulation, loaded once per run. */
export type Ctx = Awaited<ReturnType<typeof loadContext>>;

/**
 * `regulationId` decides which facts are loaded: the general ones, plus those that say how the company
 * falls under that regulation.
 */
/**
 * The text of a fact as a reader needs it. An answer to a question only makes sense with the question
 * ("no" on its own says nothing), so the two are joined.
 */
export function factText(f: { statement: string; source: unknown }): string {
  const src = f.source as { type?: string; question?: string } | null;
  return src?.type === "answer" && src.question ? `${src.question} Answer: ${f.statement}` : f.statement;
}

/** A value that changes when a fact the check may use is added, removed or edited. */
export function factsSignature(facts: Array<{ id: string; updatedAt: Date }>): string {
  return facts.map((f) => `${f.id}:${f.updatedAt.getTime()}`).join("|");
}

/** The same signature, read again from the database after a check ran. */
export async function currentFactsSignature(regulationId: string | null): Promise<string> {
  const facts = await prisma.fact.findMany({
    where: { status: "confirmed", OR: [{ regulationId: null }, ...(regulationId ? [{ regulationId }] : [])] },
    select: { id: true, updatedAt: true },
    orderBy: { id: "asc" },
  });
  return factsSignature(facts);
}

export async function loadOrgForChecks(regulationId: string | null = null) {
  const [allUnits, functions, processes, sops, facts] = await Promise.all([
    prisma.orgUnit.findMany({ where: { status: "confirmed" }, orderBy: { order: "asc" } }),
    prisma.orgFunction.findMany({ where: { status: "confirmed" }, orderBy: { order: "asc" } }),
    prisma.process.findMany({ where: { status: "confirmed" }, orderBy: { order: "asc" } }),
    prisma.sop.findMany({ where: { status: "confirmed" }, orderBy: { id: "asc" } }),
    prisma.fact.findMany({ where: { status: "confirmed", OR: [{ regulationId: null }, ...(regulationId ? [{ regulationId }] : [])] }, orderBy: { id: "asc" } }),
  ]);
  const company = allUnits.find((u) => u.kind === "company");
  const group = allUnits.find((u) => u.kind === "group");
  const businessUnits = allUnits.filter((u) => u.kind === "unit" && u.inScope);
  /** Answers already given: keyed by topic and unit, and by exact wording and unit, as questionKey() builds them. */
  const answeredQuestions = new Set<string>();
  for (const f of facts) {
    const src = f.source as { type?: string; question?: string; topic?: string } | null;
    if (src?.type !== "answer" || !src.question) continue;
    answeredQuestions.add(questionKey({ question: src.question }, f.unitId));
    if (src.topic) answeredQuestions.add(questionKey({ question: src.question, topic: src.topic }, f.unitId));
  }
  /** The units of the check tree: business units in scope, then the group functions node. */
  const units = [...businessUnits, ...(group ? [group] : [])];
  const unitName = (id: string) => (id === "group" ? group?.name ?? "Group functions" : allUnits.find((u) => u.id === id)?.name ?? id);
  const parentName = (id: string) => {
    const u = allUnits.find((x) => x.id === id);
    return allUnits.find((x) => x.id === u?.parentId)?.name ?? "";
  };
  const toFactIn = (f: (typeof facts)[number]): FactIn => ({ id: f.id, unitId: f.unitId, unitName: f.unitId ? unitName(f.unitId) : company?.name ?? "Company", statement: factText(f), tags: f.tags });
  /** how the company falls under the regulation; always company level */
  const regulationFacts = facts.filter((f) => f.regulationId !== null);
  const generalFacts = facts.filter((f) => f.regulationId === null);
  const factsOf = (unitId: string) => generalFacts.filter((f) => (unitId === group?.id ? f.unitId === null || f.unitId === unitId : f.unitId === unitId)).map(toFactIn);
  const scopeName = [...new Set(businessUnits.map((u) => {
    const biz = allUnits.find((x) => x.id === u.parentId);
    return allUnits.find((x) => x.id === biz?.parentId)?.name ?? biz?.name ?? "";
  }))].filter(Boolean).join(", ");
  return {
    company, group, businessUnits, units, allUnits, functions, processes, sops, facts, regulationFacts, generalFacts,
    answeredQuestions, unitName, parentName, toFactIn, factsOf, scopeName,
    functionsOf: (unitId: string) => functions.filter((f) => f.unitId === unitId),
    processesOf: (key: string) => processes.filter((p) => p.ownerFunctionKey === key),
    sopsOf: (processId: string) => sops.filter((s) => s.processId === processId),
  };
}

export async function loadContext(regulationId: string) {
  const regulation = await prisma.regulation.findUnique({ where: { id: regulationId } });
  if (!regulation) throw new HttpError(404, "Unknown regulation");
  const org = await loadOrgForChecks(regulationId);
  if (!org.company) throw new HttpError(409, "No organisation loaded.");
  const scopeCheck = await prisma.scopeCheck.findUnique({ where: { regulationId } });
  const nodes = await prisma.regNode.findMany({ where: { regulationId }, orderBy: { order: "asc" } });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const pathOf = (n: RegNode): string => {
    const parts: string[] = [];
    let p = n.parentId ? byId.get(n.parentId) : undefined;
    while (p) { parts.unshift(`${p.label}${p.title ? " " + p.title : ""}`); p = p.parentId ? byId.get(p.parentId) : undefined; }
    return parts.join(" › ");
  };
  const toArticleIn = (n: RegNode): ArticleIn => ({ id: n.id, label: n.label, title: n.title, path: pathOf(n), text: n.text });
  return {
    ...org, regulation, scopeCheck, nodes, toArticleIn,
    regulationIn: { id: regulation.id, title: regulation.title, shortTitle: regulation.shortTitle },
    companyName: org.company.name,
    assessable: nodes.filter((n) => n.kind === "article" || n.kind === "annex"),
  };
}
