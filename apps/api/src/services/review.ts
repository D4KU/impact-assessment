/** What a person does to the model's verdicts: grey out, bring back, revert, re-check a branch, verify, answer a question. */
import { prisma } from "@hlia/db";
import { questionKey } from "@hlia/shared";
import { assessArticle } from "./assess";
import { loadContext } from "./context";
import { createFact, HttpError } from "./org";
import { buildTree } from "./tree";
import { addressedTo, mayVerify, viewOf, type Actor } from "./access";
import { staleWhere } from "./stale-scope";

const layerOf = (key: string) => (key === "company" ? "company" : key.startsWith("u:") ? "unit" : key.startsWith("f:") ? "function" : "process");

async function nodeOr404(regNodeId: string) {
  const node = await prisma.regNode.findUnique({ where: { id: regNodeId } });
  if (!node) throw new HttpError(404, "Unknown article");
  return node;
}

const LEAD: Actor = { id: "", name: "", title: "", lead: true, functions: [], functionIds: new Set(), unitIds: new Set(), unitName: null };

/** The check of one article as the given person may see it (everything, without a person). */
export async function getArticleTree(regNodeId: string, actor: Actor = LEAD) {
  const node = await nodeOr404(regNodeId);
  const ctx = await loadContext(node.regulationId);
  const rows = await prisma.nodeVerdict.findMany({ where: { regNodeId } });
  const review = await prisma.articleReview.findUnique({ where: { regNodeId } });
  const tree = buildTree(ctx, rows);
  return {
    regNodeId, label: node.label, title: node.title,
    checked: rows.length > 0, stale: rows.some((r) => r.stale),
    verified: review ? { by: review.verifiedBy, at: review.verifiedAt } : null,
    canVerify: mayVerify(actor, tree),
    tree: viewOf(actor, tree),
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
  const ctx = await loadContext(node.regulationId);
  const rows = await prisma.nodeVerdict.findMany({ where: { regNodeId } });
  if (!mayVerify(actor, buildTree(ctx, rows)))
    throw new HttpError(403, `${actor.name} can only verify an article that applies to their function.`);
  if (!verified) {
    // an owner may take back their own sign-off, not someone else's
    const review = await prisma.articleReview.findUnique({ where: { regNodeId } });
    if (!actor.lead && review && review.verifiedBy !== by)
      throw new HttpError(403, `${actor.name} can only withdraw their own verification.`);
    await prisma.articleReview.deleteMany({ where: { regNodeId } });
  } else {
    if (!rows.length) throw new HttpError(409, "This article has not been checked yet.");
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
 * A new or changed fact can change any verdict that rests on it: the rows whose step was shown it.
 * Fact about one regulation: every verdict of that regulation.
 * General company-level fact: the company row of every article, and the group node's row.
 * Unit-level fact: the row of that unit. Which rows read which facts is in services/stale-scope.ts.
 */
export async function markStaleForFact(fact: { unitId: string | null; regulationId?: string | null }) {
  const group = await prisma.orgUnit.findFirst({ where: { kind: "group" }, select: { id: true } });
  await prisma.nodeVerdict.updateMany({ where: staleWhere(fact, group?.id ?? null), data: { stale: true } });
}

/** An answered question becomes a fact with its own id, so later verdicts can cite it. The topic lets it answer every wording of the question. */
export async function answerQuestion(input: { question: string; topic?: string | null; answer: string; unitId: string | null; by: string }) {
  if (!input.answer.trim()) throw new HttpError(400, "The answer is empty.");
  const fact = await createFact({
    unitId: input.unitId, statement: input.answer, status: "confirmed",
    source: { type: "answer", question: input.question, ...(input.topic ? { topic: input.topic } : {}), by: input.by, at: new Date().toISOString() },
  });
  await markStaleForFact(fact);
  return fact;
}

/**
 * Open questions across the regulation, grouped by topic and unit (by wording for a question without a topic),
 * with the articles that raised them. The first wording seen is the one shown.
 * For a function owner: only the questions addressed to their function.
 */
export async function openQuestions(regulationId: string, actor: Actor = LEAD) {
  // a reset removes the organisation: there is nothing to ask about, and the UI must not keep a stale count
  if (!(await prisma.orgUnit.count({ where: { kind: "company" } }))) return [];
  const ctx = await loadContext(regulationId);
  const rows = await prisma.nodeVerdict.findMany({ where: { regulationId } });
  const byArticle = new Map<string, typeof rows>();
  for (const r of rows) byArticle.set(r.regNodeId, [...(byArticle.get(r.regNodeId) ?? []), r]);
  type Answer = { factId: string; statement: string; question: string; unitId: string | null };
  /** every answer under its wording key and, if it has one, its topic key */
  const answers = new Map<string, Answer>();
  const allFacts = await prisma.fact.findMany();
  for (const f of allFacts) {
    const src = f.source as any;
    if (src?.type !== "answer") continue;
    const a: Answer = { factId: f.id, statement: f.statement, question: String(src.question ?? ""), unitId: f.unitId };
    answers.set(questionKey({ question: a.question }, f.unitId), a);
    if (src.topic) answers.set(questionKey({ question: a.question, topic: src.topic }, f.unitId), a);
  }
  type Q = { id: string; question: string; topic: string | null; askFunction: string | null; unitId: string | null; unitName: string; articles: Array<{ id: string; label: string }>; answer: { factId: string; statement: string } | null };
  const out = new Map<string, Q>();
  const used = new Set<string>();
  const add = (q: { question: string; topic?: string | null; askFunction: string | null }, unitId: string | null, article?: { id: string; label: string }) => {
    const id = questionKey(q, unitId);
    let entry = out.get(id);
    if (!entry) {
      const a = answers.get(id) ?? answers.get(questionKey({ question: q.question }, unitId)) ?? null;
      if (a) used.add(a.factId);
      entry = { id, question: q.question, topic: q.topic || null, askFunction: q.askFunction, unitId, unitName: unitId ? ctx.unitName(unitId) : ctx.companyName, articles: [], answer: a ? { factId: a.factId, statement: a.statement } : null };
      out.set(id, entry);
    }
    if (article && !entry.articles.some((x) => x.id === article.id)) entry.articles.push(article);
  };
  for (const q of ((ctx.scopeCheck?.openQuestions as any) ?? []) as Array<{ question: string; topic?: string; askFunction: string | null }>) add(q, null);
  for (const n of ctx.assessable) {
    const mine = byArticle.get(n.id);
    if (!mine) continue;
    const tree = buildTree(ctx, mine, { keepAnsweredQuestions: true });
    const visit = (t: typeof tree, unitId: string | null) => {
      if (t.blocked || t.effective === "not") return;
      const uid = t.layer === "unit" ? t.key.slice(2) : unitId;
      for (const q of (t.extra?.openQuestions ?? []) as Array<{ question: string; topic?: string; askFunction: string | null }>) add(q, uid, { id: n.id, label: n.label });
      t.children.forEach((c) => visit(c, uid));
    };
    visit(tree, null);
  }
  // answered questions that no verdict raises any more are kept as history
  for (const a of new Set(answers.values())) {
    if (used.has(a.factId)) continue;
    const id = questionKey({ question: a.question }, a.unitId);
    out.set(id, { id, question: a.question, topic: null, askFunction: null, unitId: a.unitId, unitName: a.unitId ? ctx.unitName(a.unitId) : ctx.companyName, articles: [], answer: { factId: a.factId, statement: a.statement } });
  }
  return [...out.values()].filter((q) => addressedTo(actor, q));
}
