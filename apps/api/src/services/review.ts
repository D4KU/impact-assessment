/** What a person does to the model's verdicts: grey out, bring back, revert, re-check a branch, verify, answer a question. */
import { prisma } from "@hlia/db";
import { assessArticle } from "./assess";
import { loadContext } from "./context";
import { createFact, HttpError } from "./org";
import { buildTree } from "./tree";
import { addressedTo, viewOf, type Actor } from "./access";

const layerOf = (key: string) => (key === "company" ? "company" : key.startsWith("u:") ? "unit" : key.startsWith("f:") ? "function" : "process");

async function nodeOr404(regNodeId: string) {
  const node = await prisma.regNode.findUnique({ where: { id: regNodeId } });
  if (!node) throw new HttpError(404, "Unknown article");
  return node;
}

const LEAD: Actor = { id: "", name: "", title: "", lead: true, functions: [], functionIds: new Set(), unitIds: new Set() };

/** The check of one article as the given person may see it (everything, without a person). */
export async function getArticleTree(regNodeId: string, actor: Actor = LEAD) {
  const node = await nodeOr404(regNodeId);
  const ctx = await loadContext(node.regulationId);
  const rows = await prisma.nodeVerdict.findMany({ where: { regNodeId } });
  const review = await prisma.articleReview.findUnique({ where: { regNodeId } });
  return {
    regNodeId, label: node.label, title: node.title,
    checked: rows.length > 0, stale: rows.some((r) => r.stale),
    verified: review ? { by: review.verifiedBy, at: review.verifiedAt } : null,
    tree: viewOf(actor, buildTree(ctx, rows)),
  };
}

/**
 * Exclude ("not"), bring back ("applies") or revert to the model's verdict (null). The model's verdict stays stored.
 * A decision against the model, or where the model said nothing, needs a reason: it is the only record of why.
 */
export async function setHuman(regNodeId: string, key: string, state: "applies" | "not" | null, by: string, comment = "", actor: Actor = LEAD) {
  const node = await nodeOr404(regNodeId);
  const row = await prisma.nodeVerdict.findUnique({ where: { regNodeId_key: { regNodeId, key } } });
  comment = comment.trim();
  if (state !== null && (row?.aiState ?? "unchecked") !== state && comment.length < 3)
    throw new HttpError(400, "Give a short reason. This decision goes against the model's verdict, and the reason is the only record of why.");
  if (state === null) {
    if (row) {
      if (row.aiState === "unchecked" && !row.aiReason) await prisma.nodeVerdict.delete({ where: { id: row.id } });
      else await prisma.nodeVerdict.update({ where: { id: row.id }, data: { humanState: null, humanBy: null, humanAt: null, humanComment: null } });
    }
  } else {
    const human = { humanState: state, humanBy: by, humanAt: new Date(), humanComment: comment };
    await prisma.nodeVerdict.upsert({
      where: { regNodeId_key: { regNodeId, key } },
      create: { regulationId: node.regulationId, regNodeId, key, layer: layerOf(key), aiState: "unchecked", ...human },
      update: human,
    });
  }
  // a verification covers the tree as it was when it was given
  await prisma.articleReview.deleteMany({ where: { regNodeId } });
  return getArticleTree(regNodeId, actor);
}

/** Re-runs the model for the whole article, or only below one node a person brought back. */
export async function checkArticle(regNodeId: string, key?: string, actor: Actor = LEAD) {
  const node = await nodeOr404(regNodeId);
  const ctx = await loadContext(node.regulationId);
  if (!ctx.scopeCheck) throw new HttpError(409, "State how the company falls under the regulation first.");
  let unitIds: string[] | undefined;
  if (key?.startsWith("u:")) unitIds = [key.slice(2)];
  else if (key?.startsWith("f:") || key?.startsWith("p:")) {
    const fnId = key.startsWith("f:") ? key.slice(2) : key.split(":")[1];
    const fn = ctx.functions.find((f) => f.id === fnId);
    if (!fn) throw new HttpError(404, "Unknown function");
    unitIds = [fn.unitId];
  }
  await assessArticle(ctx, node, { unitIds });
  await prisma.articleReview.deleteMany({ where: { regNodeId } });
  return getArticleTree(regNodeId, actor);
}

export async function verifyArticle(regNodeId: string, by: string, verified: boolean, actor: Actor = LEAD) {
  const node = await nodeOr404(regNodeId);
  if (!verified) await prisma.articleReview.deleteMany({ where: { regNodeId } });
  else {
    if (!(await prisma.nodeVerdict.count({ where: { regNodeId } }))) throw new HttpError(409, "This article has not been checked yet.");
    await prisma.articleReview.upsert({
      where: { regNodeId },
      create: { regNodeId, regulationId: node.regulationId, verifiedBy: by },
      update: { verifiedBy: by, verifiedAt: new Date() },
    });
  }
  return getArticleTree(regNodeId, actor);
}

/** Verifies every checked article whose model verdict nobody changed and that has no open question. */
export async function verifyAllClear(regulationId: string, by: string) {
  const ctx = await loadContext(regulationId);
  const rows = await prisma.nodeVerdict.findMany({ where: { regulationId } });
  const reviewed = new Set((await prisma.articleReview.findMany({ where: { regulationId } })).map((r) => r.regNodeId));
  let count = 0;
  for (const n of ctx.assessable) {
    const mine = rows.filter((r) => r.regNodeId === n.id);
    if (!mine.length || reviewed.has(n.id) || mine.some((r) => r.stale)) continue;
    const company = mine.find((r) => r.key === "company");
    // only the clear "does not apply" cases with high confidence qualify for bulk verification
    if (!company || (company.humanState ?? company.aiState) !== "not" || company.confidence !== "high") continue;
    await prisma.articleReview.create({ data: { regNodeId: n.id, regulationId, verifiedBy: by } });
    count++;
  }
  return { verified: count };
}

/**
 * A new or changed fact can change any verdict that rests on it.
 * Fact about one regulation: every verdict of that regulation becomes stale.
 * General company-level fact: every verdict. Unit-level fact: the verdicts about that unit.
 */
export async function markStaleForFact(fact: { unitId: string | null; regulationId?: string | null }) {
  if (fact.regulationId) await prisma.nodeVerdict.updateMany({ where: { regulationId: fact.regulationId }, data: { stale: true } });
  else if (fact.unitId === null) await prisma.nodeVerdict.updateMany({ data: { stale: true } });
  else await prisma.nodeVerdict.updateMany({ where: { key: `u:${fact.unitId}` }, data: { stale: true } });
}

/** An answered question becomes a fact with its own id, so later verdicts can cite it. */
export async function answerQuestion(input: { question: string; answer: string; unitId: string | null; by: string }) {
  if (!input.answer.trim()) throw new HttpError(400, "The answer is empty.");
  const fact = await createFact({
    unitId: input.unitId, statement: input.answer, status: "confirmed",
    source: { type: "answer", question: input.question, by: input.by, at: new Date().toISOString() },
  });
  await markStaleForFact(fact);
  return fact;
}

/** Open questions across the regulation, grouped by question and unit, with the articles that raised them. */
/** For a function owner: only the questions addressed to their function. */
export async function openQuestions(regulationId: string, actor: Actor = LEAD) {
  // a reset removes the organisation: there is nothing to ask about, and the UI must not keep a stale count
  if (!(await prisma.orgUnit.count({ where: { kind: "company" } }))) return [];
  const ctx = await loadContext(regulationId);
  const rows = await prisma.nodeVerdict.findMany({ where: { regulationId } });
  const byArticle = new Map<string, typeof rows>();
  for (const r of rows) byArticle.set(r.regNodeId, [...(byArticle.get(r.regNodeId) ?? []), r]);
  const answers = new Map<string, { factId: string; statement: string }>();
  const allFacts = await prisma.fact.findMany();
  for (const f of allFacts) {
    const src = f.source as any;
    if (src?.type === "answer") answers.set(`${src.question}|${f.unitId ?? ""}`, { factId: f.id, statement: f.statement });
  }
  type Q = { id: string; question: string; askFunction: string | null; unitId: string | null; unitName: string; articles: Array<{ id: string; label: string }>; answer: { factId: string; statement: string } | null };
  const out = new Map<string, Q>();
  const add = (question: string, askFunction: string | null, unitId: string | null, article?: { id: string; label: string }) => {
    const id = `${question}|${unitId ?? ""}`;
    const q = out.get(id) ?? { id, question, askFunction, unitId, unitName: unitId ? ctx.unitName(unitId) : ctx.companyName, articles: [], answer: answers.get(id) ?? null };
    if (article && !q.articles.some((a) => a.id === article.id)) q.articles.push(article);
    out.set(id, q);
  };
  for (const q of ((ctx.scopeCheck?.openQuestions as any) ?? []) as Array<{ question: string; askFunction: string | null }>) add(q.question, q.askFunction, null);
  for (const n of ctx.assessable) {
    const mine = byArticle.get(n.id);
    if (!mine) continue;
    const tree = buildTree(ctx, mine, { keepAnsweredQuestions: true });
    const visit = (t: typeof tree, unitId: string | null) => {
      if (t.blocked || t.effective === "not") return;
      const uid = t.layer === "unit" ? t.key.slice(2) : unitId;
      for (const q of (t.extra?.openQuestions ?? []) as Array<{ question: string; askFunction: string | null }>) add(q.question, q.askFunction, uid, { id: n.id, label: n.label });
      t.children.forEach((c) => visit(c, uid));
    };
    visit(tree, null);
  }
  // answered questions that no verdict raises any more are kept as history
  for (const [id, a] of answers) {
    if (out.has(id)) continue;
    const [question, unitId] = id.split("|");
    out.set(id, { id, question, askFunction: null, unitId: unitId || null, unitName: unitId ? ctx.unitName(unitId) : ctx.companyName, articles: [], answer: a });
  }
  return [...out.values()].filter((q) => addressedTo(actor, q));
}
