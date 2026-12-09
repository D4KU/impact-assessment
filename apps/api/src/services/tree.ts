import { prisma } from "@hlia/db";
import type { NodeVerdict } from "@hlia/db";
import { questionKey, type NodeState } from "@hlia/shared";
import { factText, type Ctx } from "./context";
import { ownRows, type Actor } from "./access";

export type TreeNode = {
  key: string;
  layer: "company" | "unit" | "function" | "process";
  label: string;
  sublabel: string;
  ai: { state: NodeState; by: string; reason: string; confidence: string | null } | null;
  human: { state: NodeState; by: string; at: string; comment: string } | null;
  effective: NodeState;
  /** an ancestor does not apply, so this node is greyed with it */
  blocked: boolean;
  facts: Array<{ id: string; statement: string }>;
  extra: any;
  stale: boolean;
  /** applies, but nothing below it has been checked yet */
  canCheckBranch: boolean;
  /** the model asked for information, every question has been answered since, and the verdict waits for a re-check */
  answered: boolean;
  /** the person looking at the tree may decide on this row (set per viewer in services/access.ts) */
  canEdit: boolean;
  children: TreeNode[];
};

/** Builds the tree company > units > functions > processes and lays the verdict rows of one article over it. */
export function buildTree(ctx: Ctx, rows: NodeVerdict[], opts: { keepAnsweredQuestions?: boolean } = {}): TreeNode {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const statements = new Map(ctx.facts.map((f) => [f.id, factText(f)]));

  const make = (key: string, layer: TreeNode["layer"], label: string, sublabel: string, parentOk: boolean, extra: any = {}, unitId: string | null = null): TreeNode => {
    const r = byKey.get(key);
    let effective = ((r?.humanState ?? r?.aiState) as NodeState) ?? "unchecked";
    let answered = false;
    const merged = { ...((r?.extra as any) ?? {}), ...extra };
    // A question that has been answered is no longer open, even before the article is re-checked.
    // The stored model answer keeps its question list; the answer fact decides what the reader sees.
    if (!opts.keepAnsweredQuestions && Array.isArray(merged.openQuestions)) {
      const stored = merged.openQuestions as any[];
      // by topic, so a rewording of an answered question is answered too; by wording for a question without a topic
      const open = stored.filter((q: any) => !ctx.answeredQuestions.has(questionKey(q, unitId)) && !ctx.answeredQuestions.has(questionKey({ question: q?.question }, unitId)));
      merged.openQuestions = open;
      // S4 is given no facts, so a function-level "needs_info" only exists to carry its question. Once every
      // question is answered there is nothing left to wait for: the function is responsible. This keeps the
      // row out of "needs info" until the article is re-checked, without changing the stored model verdict.
      if (effective === "needs_info" && stored.length > 0 && open.length === 0) {
        if (layer === "function") effective = "applies";
        else {
          // At the company and unit layers the answer is a fact the verdict rests on, so what the model would now say is unknown
          // until the article is checked again. "Needs information" is no longer true, though: the row waits for a re-check.
          effective = "unchecked";
          answered = true;
        }
      }
    }
    return {
      key, layer, label, sublabel,
      ai: r ? { state: r.aiState as NodeState, by: r.aiBy, reason: r.aiReason, confidence: r.confidence } : null,
      human: r?.humanState ? { state: r.humanState as NodeState, by: r.humanBy ?? "", at: r.humanAt?.toISOString() ?? "", comment: r.humanComment ?? "" } : null,
      effective, blocked: !parentOk,
      facts: (r?.citedFactIds ?? []).filter((id) => statements.has(id)).map((id) => ({ id, statement: statements.get(id)! })),
      extra: merged,
      stale: r?.stale ?? false, canCheckBranch: false, answered, canEdit: true, children: [],
    };
  };

  const root = make("company", "company", ctx.companyName, "Company", true);
  const rootOk = root.effective === "applies";
  for (const u of ctx.units) {
    const unit = make(`u:${u.id}`, "unit", u.name, u.kind === "group" ? "Company level" : ctx.parentName(u.id), rootOk, {}, u.id);
    const unitOk = rootOk && unit.effective === "applies";
    for (const f of ctx.functionsOf(u.id)) {
      const fn = make(`f:${f.id}`, "function", f.name, f.ownerName, unitOk, { ownerName: f.ownerName }, u.id);
      const fnOk = unitOk && fn.effective === "applies";
      for (const p of ctx.processesOf(f.key)) {
        const sops = ctx.sopsOf(p.id).map((s) => ({ id: s.id, title: s.title }));
        fn.children.push(make(`p:${f.id}:${p.id}`, "process", `${p.id} ${p.name}`, "", fnOk, { processId: p.id, sops }, u.id));
      }
      fn.canCheckBranch = fnOk && fn.children.length > 0 && fn.children.every((c) => !c.ai || c.ai.state === "unchecked");
      unit.children.push(fn);
    }
    unit.canCheckBranch = unitOk && unit.children.length > 0 && unit.children.every((c) => !c.ai || c.ai.state === "unchecked");
    root.children.push(unit);
  }
  root.canCheckBranch = rootOk && root.children.every((c) => !c.ai || c.ai.state === "unchecked");
  return root;
}

export function walk(node: TreeNode, fn: (n: TreeNode, parents: TreeNode[]) => void, parents: TreeNode[] = []) {
  fn(node, parents);
  for (const c of node.children) walk(c, fn, [...parents, node]);
}

export type Letter = "A" | "NA" | "?" | "-";

/**
 * The status shown in the table of contents, derived from the tree.
 * "?" wins over "A": a needs_info anywhere under an applying company leaves the article unsettled, even
 * when a unit or function already applies. "A" therefore means at least one unit applies and no row is
 * waiting for information; an unchecked branch is a separate gap and does not override A.
 */
export function letterOf(tree: TreeNode): Letter {
  if (!tree.ai && !tree.human) return "-";
  if (tree.effective === "unchecked") return "-";
  if (tree.effective === "needs_info") return "?";
  if (tree.effective !== "applies") return "NA";
  let applies = false, needs = false, unknown = false, waiting = false;
  walk(tree, (n) => {
    if (n === tree || n.blocked || n.effective === "not") return;
    if (n.effective === "needs_info") needs = true;
    else if (n.effective === "applies") applies = true;
    else if (n.effective === "unchecked") { if (n.answered) waiting = true; else unknown = true; }
  });
  if (needs) return "?";
  if (applies) return "A";
  if (unknown) return "?";
  // a unit whose question was answered and that is not checked again yet: nothing stands for the article, and it is not asking for anything
  if (waiting) return "-";
  return "NA";
}

/** True when a node that is not greyed still carries a question nobody has answered. */
export function hasOpenQuestion(tree: TreeNode): boolean {
  let open = false;
  walk(tree, (n) => {
    if (!n.blocked && n.effective !== "not" && Array.isArray(n.extra?.openQuestions) && n.extra.openQuestions.length > 0) open = true;
  });
  return open;
}

export async function rowsByArticle(regulationId: string) {
  const rows = await prisma.nodeVerdict.findMany({ where: { regulationId } });
  const map = new Map<string, NodeVerdict[]>();
  for (const r of rows) map.set(r.regNodeId, [...(map.get(r.regNodeId) ?? []), r]);
  return map;
}

/**
 * The letter an owner sees: does the article reach one of their functions?
 * "?" again wins over "A": one of their rows waiting for information keeps the whole article open for them.
 */
export function letterForOwner(tree: TreeNode, actor: Actor): Letter {
  if ((!tree.ai && !tree.human) || tree.effective === "unchecked") return "-";
  const mine = ownRows(actor, tree);
  if (tree.effective === "needs_info") return "?";
  if (tree.children.some((u) => actor.unitIds.has(u.key.slice(2)) && !u.blocked && u.effective === "needs_info")) return "?";
  if (tree.children.some((u) => actor.unitIds.has(u.key.slice(2)) && !u.blocked && u.answered)) return "-";
  if (mine.some((f) => !f.blocked && f.effective === "needs_info")) return "?";
  if (mine.some((f) => !f.blocked && f.effective === "applies")) return "A";
  if (mine.some((f) => !f.blocked && f.effective === "unchecked")) return "?";
  return "NA";
}

/** The latest version on each article's stack. */
async function latestOfEach(regulationId: string) {
  const rows = await prisma.verdictText.findMany({ where: { regulationId, status: "current" }, orderBy: { version: "desc" } });
  const out = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!out.has(r.regNodeId)) out.set(r.regNodeId, r);
  return out;
}

/** Verdicts a person set: the letter of the latest version of each article whose latest version a person wrote. */
export async function editedLetters(regulationId: string): Promise<Map<string, Letter>> {
  return new Map([...(await latestOfEach(regulationId))].filter(([, r]) => r.by !== "model").map(([id, r]) => [id, r.letter as Letter]));
}

/** Who verified a version and when, or null: see verifiedArticles. */
export function verifiedBy(r: { by: string; createdAt: Date; decidedBy: string | null; decidedAt: Date | null }): { by: string; at: Date } | null {
  if (r.by !== "model") return { by: r.by, at: r.createdAt };
  return r.decidedBy && r.decidedAt ? { by: r.decidedBy, at: r.decidedAt } : null;
}

/**
 * An article is verified when a person stands behind its latest version: they wrote it (an edit, or taking over the
 * model's only version as it stands, services/verdict-text.ts verifyVersion), or they accepted it as the model's
 * proposal.
 */
export async function verifiedArticles(regulationId: string): Promise<Map<string, { by: string; at: Date }>> {
  const out = new Map<string, { by: string; at: Date }>();
  for (const [id, r] of await latestOfEach(regulationId)) { const v = verifiedBy(r); if (v) out.set(id, v); }
  return out;
}

/** Status per article and totals. For a function owner both are about their functions only. */
export async function regulationStatus(ctx: Ctx, actor?: Actor) {
  const owner = actor && !actor.lead ? actor : null;
  const map = await rowsByArticle(ctx.regulation.id);
  const reviews = await verifiedArticles(ctx.regulation.id);
  const edited = await editedLetters(ctx.regulation.id);
  const articles: Record<string, { letter: Letter; verified: boolean; stale: boolean; question: boolean; changed: boolean; confidence: string | null }> = {};
  const counts = { A: 0, NA: 0, Q: 0, none: 0, verified: 0, stale: 0, total: ctx.assessable.length };
  for (const n of ctx.assessable) {
    const rows = map.get(n.id) ?? [];
    const tree = buildTree(ctx, rows);
    const letter = owner ? letterForOwner(tree, owner) : edited.get(n.id) ?? letterOf(tree);
    const stale = rows.some((r) => r.stale);
    const verified = reviews.has(n.id);
    const company = rows.find((r) => r.key === "company");
    const question = owner ? ownRows(owner, tree).some(hasOpenQuestion) : hasOpenQuestion(tree);
    const changed = rows.some((r) => r.humanState && r.humanState !== r.aiState && (!owner || owner.functionIds.has(r.key.split(":")[1] ?? "")));
    articles[n.id] = { letter, verified, stale, question, changed, confidence: company?.confidence ?? null };
    if (letter === "A") counts.A++; else if (letter === "NA") counts.NA++; else if (letter === "?") counts.Q++; else counts.none++;
    if (verified) counts.verified++;
    if (stale) counts.stale++;
  }
  return { articles, counts };
}
