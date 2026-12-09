/**
 * The final verdict of one article as text: what the Excel export writes in its row (verdict, rationale, functional
 * areas, processes), kept as a stack of versions a person can edit.
 *
 * Versions are never changed. The model's proposal is version 1; a person's edit adds the next version on top of the
 * latest one, and only the latest can be edited. When the check changes (a re-check, a decision in the tree), its new
 * proposal is added on top too, so nobody's wording is lost and the stack shows what moved.
 */
import { prisma, type NodeVerdict } from "@hlia/db";
import { loadContext, type Ctx } from "./context";
import { HttpError } from "./org";
import { buildTree, letterOf, walk, type Letter } from "./tree";
import { mayVerify, type Actor } from "./access";

export const VERDICT: Record<Letter, string> = { A: "Applicable", NA: "Not Applicable", "?": "Needs information", "-": "Not checked" };

export type ArticleSummary = { letter: Letter; rationale: string; functions: string[]; processes: string[] };

/** One article as the export's first sheet shows it. */
export function summarize(ctx: Ctx, rows: NodeVerdict[]): ArticleSummary {
  const tree = buildTree(ctx, rows);
  const letter = letterOf(tree);
  const fns: string[] = [], lead: string[] = [], procs: string[] = [], unitReasons: string[] = [];
  walk(tree, (t) => {
    if (t.blocked || t.effective !== "applies") return;
    if (t.layer === "unit") unitReasons.push(`${t.label}: ${t.human && t.ai?.state !== "applies" ? `set by ${t.human.by}${t.human.comment ? ` (${t.human.comment})` : ""}` : t.ai?.reason ?? ""}`);
    if (t.layer === "function") { if (!fns.includes(t.label)) fns.push(t.label); if (t.extra?.lead && !lead.includes(t.label)) lead.push(t.label); }
    if (t.layer === "process") {
      const sops = (t.extra?.sops ?? []).map((s: any) => s.id).join(", ");
      const text = `${t.label}${sops ? ` (${sops})` : ""}`;
      if (!procs.includes(text)) procs.push(text);
    }
  });
  const companyReason = tree.human && tree.ai?.state !== tree.human.state ? `Decided by ${tree.human.by}${tree.human.comment ? `: ${tree.human.comment}` : ""}. Model: ${tree.ai?.reason ?? ""}` : tree.ai?.reason ?? "";
  const rationale = letter === "A" ? [companyReason, ...unitReasons].filter(Boolean).join("\n") : companyReason;
  return { letter, rationale, functions: lead.length ? lead : fns, processes: procs };
}

/** The proposal as one text, in the order of the export's columns. Empty for an article that was not checked. */
export function proposalText(ctx: Ctx, rows: NodeVerdict[]): string {
  if (!rows.length) return "";
  const s = summarize(ctx, rows);
  if (s.letter === "-") return "";
  const scope = ctx.scopeName || ctx.companyName;
  const parts = [`${VERDICT[s.letter]} to ${scope}.`];
  if (s.rationale) parts.push(s.rationale);
  if (s.letter === "A") {
    parts.push(`Functional areas: ${s.functions.join(", ") || "none named"}`);
    parts.push(`Processes impacted: ${s.processes.join(", ") || "none named"}`);
  }
  return parts.join("\n\n");
}

export type VerdictVersion = { version: number; text: string; by: string; model: boolean; at: Date };
export type VerdictTexts = { regNodeId: string; label: string; title: string; checked: boolean; letter: Letter; canEdit: boolean; verified: { by: string; at: Date } | null; versions: VerdictVersion[] };

const shape = (v: { version: number; text: string; by: string; createdAt: Date }): VerdictVersion => ({ version: v.version, text: v.text, by: v.by, model: v.by === "model", at: v.createdAt });

/**
 * The stack of versions for one article, newest first. If the check now proposes something other than the model's
 * latest version, that proposal is added on top first.
 */
export async function getVerdictTexts(regNodeId: string, actor: Actor): Promise<VerdictTexts> {
  const node = await prisma.regNode.findUnique({ where: { id: regNodeId } });
  if (!node) throw new HttpError(404, "Unknown article");
  const ctx = await loadContext(node.regulationId);
  const rows = await prisma.nodeVerdict.findMany({ where: { regNodeId } });
  const review = await prisma.articleReview.findUnique({ where: { regNodeId } });
  const tree = buildTree(ctx, rows);
  // during a run the tree fills in row by row; only a finished article gets a proposal of its own
  const running = !!(await prisma.run.findFirst({ where: { regulationId: node.regulationId, status: "running" } }));
  const proposal = proposalText(ctx, rows);
  let versions = await prisma.verdictText.findMany({ where: { regNodeId }, orderBy: { version: "desc" } });
  const lastModel = versions.find((v) => v.by === "model");
  if (proposal && !running && lastModel?.text !== proposal) {
    const created = await prisma.verdictText.create({ data: { regulationId: node.regulationId, regNodeId, version: (versions[0]?.version ?? 0) + 1, text: proposal, by: "model" } })
      // a second reader added the same proposal a moment earlier
      .catch(() => null);
    if (created) versions = [created, ...versions];
    else versions = await prisma.verdictText.findMany({ where: { regNodeId }, orderBy: { version: "desc" } });
  }
  return {
    regNodeId, label: node.label, title: node.title, checked: rows.length > 0, letter: letterOf(tree),
    canEdit: rows.length > 0 && mayVerify(actor, tree),
    verified: review ? { by: review.verifiedBy, at: review.verifiedAt } : null,
    versions: versions.map(shape),
  };
}

/**
 * A person's edit: always a new version on top. `base` is the version the person edited; if someone saved a newer
 * one in the meantime, the edit is refused instead of hiding theirs.
 */
export async function addVersion(regNodeId: string, base: number, text: string, actor: Actor) {
  const node = await prisma.regNode.findUnique({ where: { id: regNodeId } });
  if (!node) throw new HttpError(404, "Unknown article");
  const ctx = await loadContext(node.regulationId);
  const rows = await prisma.nodeVerdict.findMany({ where: { regNodeId } });
  if (!rows.length) throw new HttpError(409, "This article has not been checked yet, so there is no verdict text to edit.");
  if (!mayVerify(actor, buildTree(ctx, rows))) throw new HttpError(403, `${actor.name} may not edit the verdict of this article. The owner of the assessment and the owners of functions it concerns may.`);
  text = text.replace(/\r\n/g, "\n").trim();
  if (!text) throw new HttpError(400, "The text is empty.");
  const latest = await prisma.verdictText.findFirst({ where: { regNodeId }, orderBy: { version: "desc" } });
  if (!latest || latest.version !== base) throw new HttpError(409, `Version ${latest?.version ?? 0} is the latest now; only the latest version can be edited. Reload to see it.`);
  if (latest.text === text) throw new HttpError(400, "Nothing changed.");
  await prisma.verdictText.create({ data: { regulationId: node.regulationId, regNodeId, version: base + 1, text, by: actor.name } })
    .catch(() => { throw new HttpError(409, "Someone saved a newer version a moment ago. Reload to see it."); });
  return getVerdictTexts(regNodeId, actor);
}
