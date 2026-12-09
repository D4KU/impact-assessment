/**
 * The final verdict of one article as the Excel export writes it: rationale, functional areas and processes impacted,
 * kept as a stack of versions a person can edit.
 *
 * Versions are never changed. The model writes version 1; a person's edit of any of the three fields adds the next
 * version on top of the latest one, and only the latest can be edited. What happens when the check behind the
 * article changes depends on who wrote the latest version:
 *   - the model: its new version simply goes on top;
 *   - a person: the article is left out of runs over the whole regulation, and a re-check of this one article (by
 *     someone with edit rights) yields a proposal. The proposal waits beside the stack until someone with edit
 *     rights confirms it (it becomes the next version) or dismisses it.
 *
 * Confirming is only needed where the model would override a person's edit, which is the proposal. Every version on
 * the stack counts; the export writes the latest one and passes over a proposal nobody confirmed.
 */
import { prisma, type NodeVerdict, type RegNode } from "@hlia/db";
import { loadContext, type Ctx } from "./context";
import { HttpError } from "./org";
import { buildTree, letterOf, rowsByArticle, verifiedBy, walk, type Letter } from "./tree";
import { mayVerify, type Actor } from "./access";
import { checkArticle } from "./review";

export const VERDICT: Record<Letter, string> = { A: "Applicable", NA: "Not Applicable", "?": "Needs information", "-": "Not checked" };
const MODEL = "model";

export type VerdictFields = { rationale: string; functions: string[]; processes: string[] };
export type ArticleSummary = VerdictFields & { letter: Letter; confidence: string | null };

/** A process as the verdict names it: code, name and its SOPs in brackets. */
const processLabel = (ctx: Ctx, p: { id: string; name: string }) => {
  const sops = ctx.sopsOf(p.id).map((s) => s.id).join(", ");
  return `${p.id} ${p.name}${sops ? ` (${sops})` : ""}`;
};

/** One article as the model's check states it, in the export's columns. */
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
  return { letter, rationale, functions: lead.length ? lead : fns, processes: procs, confidence: tree.ai?.confidence ?? null };
}

/** What to pick from in the dropdowns: the functions of the units assessed and the process catalogue. */
export function optionsOf(ctx: Ctx) {
  const unitIds = new Set(ctx.units.map((u) => u.id));
  return {
    functions: [...new Set(ctx.functions.filter((f) => unitIds.has(f.unitId)).map((f) => f.name))].sort((a, b) => a.localeCompare(b)),
    processes: ctx.processes.map((p) => processLabel(ctx, p)),
  };
}

/** Trimmed, without empty entries or repeats, in the order given. */
export function cleanList(xs: unknown): string[] {
  if (!Array.isArray(xs)) return [];
  const out: string[] = [];
  for (const x of xs) { const s = String(x ?? "").trim(); if (s && !out.includes(s)) out.push(s); }
  return out;
}

/** Two versions say the same when verdict and all three fields match. */
export const sameContent = (a: VerdictFields & { letter: string }, b: VerdictFields & { letter: string }) =>
  a.letter === b.letter && a.rationale === b.rationale && a.functions.join("\n") === b.functions.join("\n") && a.processes.join("\n") === b.processes.join("\n");

type Stored = Awaited<ReturnType<typeof prisma.verdictText.findMany>>[number];

/** The stack in order, newest first, and the proposal waiting beside it. */
export function splitStack<T extends Pick<Stored, "status" | "version" | "by" | "createdAt" | "decidedBy">>(rows: T[]) {
  const current = rows.filter((r) => r.status === "current").sort((a, b) => (b.version ?? 0) - (a.version ?? 0));
  const pending = rows.find((r) => r.status === "proposal") ?? null;
  // the model's most recent version in any state: a dismissed proposal is not offered again
  const lastModel = rows.filter((r) => r.by === MODEL).sort((a, b) => +b.createdAt - +a.createdAt)[0];
  return {
    current, pending, lastModel,
    editedBy: current[0] && current[0].by !== MODEL ? current[0].by : null,
  };
}

/**
 * Brings the stored stack in line with the check: if the model's version now differs from what it last wrote, it
 * goes on top, or waits as a proposal when a person wrote the latest version. Runs when the stack is read.
 */
async function sync(ctx: Ctx, node: Pick<RegNode, "id" | "regulationId">, rows: NodeVerdict[], running: boolean): Promise<Stored[]> {
  const stored = await prisma.verdictText.findMany({ where: { regNodeId: node.id } });
  // during a run the tree fills in row by row; only a finished article gets a version of its own
  if (!rows.length || running) return stored;
  const s = summarize(ctx, rows);
  if (s.letter === "-") return stored;
  const { current, pending, lastModel, editedBy } = splitStack(stored);
  // the check says what the latest version already says (a person took over the model's version as it stood):
  // nothing to propose, and a proposal that waits is moot
  if (editedBy && sameContent(current[0], s)) {
    if (pending) { await prisma.verdictText.delete({ where: { id: pending.id } }); return prisma.verdictText.findMany({ where: { regNodeId: node.id } }); }
    return stored;
  }
  if (lastModel && sameContent(lastModel, s)) {
    // versions stored before confidence was kept: the check they match still states it
    if (lastModel.confidence === null && s.confidence) {
      await prisma.verdictText.update({ where: { id: lastModel.id }, data: { confidence: s.confidence } });
      return prisma.verdictText.findMany({ where: { regNodeId: node.id } });
    }
    return stored;
  }
  const data = { letter: s.letter, rationale: s.rationale, functions: s.functions, processes: s.processes, confidence: s.confidence };
  try {
    if (current.length && !editedBy) {
      await prisma.verdictText.create({ data: { regulationId: node.regulationId, regNodeId: node.id, version: current[0].version! + 1, by: MODEL, ...data } });
    } else if (pending && current.find((r) => r.by === MODEL && sameContent(r, s))) {
      // the check is back where the model's last version stood (a decision was reverted): nothing new to propose
      await prisma.verdictText.delete({ where: { id: pending.id } });
    } else if (pending) {
      await prisma.verdictText.update({ where: { id: pending.id }, data: { ...data, createdAt: new Date() } });
    } else {
      await prisma.verdictText.create({ data: { regulationId: node.regulationId, regNodeId: node.id, version: null, status: "proposal", by: MODEL, ...data } });
    }
  } catch {
    // a second reader added the same version a moment earlier
  }
  return prisma.verdictText.findMany({ where: { regNodeId: node.id } });
}

const isRunning = async (regulationId: string) => !!(await prisma.run.findFirst({ where: { regulationId, status: "running" } }));

/** Articles whose latest verdict version a person wrote: a run over the whole regulation leaves them alone. */
export async function editedArticles(regulationId: string): Promise<Set<string>> {
  const rows = await prisma.verdictText.findMany({ where: { regulationId, status: "current" }, orderBy: { version: "desc" } });
  const latest = new Map<string, Stored>();
  for (const r of rows) if (!latest.has(r.regNodeId)) latest.set(r.regNodeId, r);
  return new Set([...latest.values()].filter((r) => r.by !== MODEL).map((r) => r.regNodeId));
}

/**
 * For the export: the latest version of each checked article, after its stack was brought in line. A proposal
 * waiting for confirmation is not part of the stack, so it is passed over.
 */
export async function latestVersions(ctx: Ctx, rowsByNode: Map<string, NodeVerdict[]>) {
  const running = await isRunning(ctx.regulation.id);
  const out = new Map<string, Stored>();
  for (const n of ctx.assessable) {
    const rows = rowsByNode.get(n.id) ?? [];
    if (!rows.length) continue;
    const latest = splitStack(await sync(ctx, n, rows, running)).current[0];
    if (latest) out.set(n.id, latest);
  }
  return out;
}

export type VerdictVersion = VerdictFields & {
  version: number; letter: Letter; by: string; model: boolean; confidence: string | null; at: Date;
  /** who confirmed it, for a model version that came in as a proposal after a person's edit */
  confirmedBy: string | null; confirmedAt: Date | null;
};
export type VerdictProposal = VerdictFields & { letter: Letter; confidence: string | null; at: Date };
export type VerdictTexts = {
  regNodeId: string; label: string; title: string; checked: boolean; letter: Letter; verified: { by: string; at: Date } | null;
  /** the person who wrote the latest version, if it was not the model */
  editedBy: string | null;
  /** the latest version, or the proposal on top of it, is the model's: the check tree is what it rests on */
  detailsAvailable: boolean;
  canEdit: boolean;
  versions: VerdictVersion[]; proposal: VerdictProposal | null;
  options: { functions: string[]; processes: string[] };
};

const fieldsOf = (v: Stored) => ({ letter: v.letter as Letter, rationale: v.rationale, functions: v.functions, processes: v.processes, confidence: v.confidence });
const shape = (v: Stored): VerdictVersion => ({
  ...fieldsOf(v), version: v.version ?? 0, by: v.by, model: v.by === MODEL, at: v.createdAt,
  confirmedBy: v.by === MODEL ? v.decidedBy : null, confirmedAt: v.by === MODEL ? v.decidedAt : null,
});

async function load(regNodeId: string) {
  const node = await prisma.regNode.findUnique({ where: { id: regNodeId } });
  if (!node) throw new HttpError(404, "Unknown article");
  const ctx = await loadContext(node.regulationId);
  const rows = await prisma.nodeVerdict.findMany({ where: { regNodeId } });
  return { node, ctx, rows, tree: buildTree(ctx, rows) };
}

function requireEdit(actor: Actor, l: Awaited<ReturnType<typeof load>>) {
  if (!mayVerify(actor, l.tree)) throw new HttpError(403, `${actor.name} may not change the verdict of this article. The owner of the assessment and the owners of functions it concerns may.`);
}

const stackOf = async (regNodeId: string) => splitStack(await prisma.verdictText.findMany({ where: { regNodeId } }));

/** The stack of versions for one article, newest first, with the proposal waiting beside it. */
export async function getVerdictTexts(regNodeId: string, actor: Actor): Promise<VerdictTexts> {
  const { node, ctx, rows, tree } = await load(regNodeId);
  const { current, pending, editedBy } = splitStack(await sync(ctx, node, rows, await isRunning(node.regulationId)));
  return {
    regNodeId, label: node.label, title: node.title, checked: rows.length > 0, letter: current[0] ? (current[0].letter as Letter) : letterOf(tree),
    // verified: a person wrote the latest version or accepted it as the model's proposal
    verified: current[0] ? verifiedBy(current[0]) : null,
    editedBy, detailsAvailable: !!pending || current[0]?.by === MODEL, canEdit: mayVerify(actor, tree),
    versions: current.map(shape), proposal: pending ? { ...fieldsOf(pending), at: pending.createdAt } : null,
    options: optionsOf(ctx),
  };
}

/** Editing or accepting a version is the sign-off of the article. */
const signOff = (regNodeId: string, regulationId: string, by: string) =>
  prisma.articleReview.upsert({ where: { regNodeId }, create: { regNodeId, regulationId, verifiedBy: by }, update: { verifiedBy: by, verifiedAt: new Date() } });

/**
 * A person's edit of rationale, functional areas or processes: always a new version on top. `base` is the version
 * the person edited; if someone saved a newer one in the meantime, the edit is refused instead of hiding theirs.
 * Before the model has checked the article a person may write the first version; it then needs all fields, and runs over the whole regulation skip the article.
 * The verdict (applies or not) may change too, but then the rationale must change with it.
 */
export async function addVersion(regNodeId: string, base: number, input: { letter?: unknown; rationale?: unknown; functions?: unknown; processes?: unknown }, actor: Actor) {
  const l = await load(regNodeId);
  requireEdit(actor, l);
  const latest = (await stackOf(regNodeId)).current[0];
  if ((latest?.version ?? 0) !== base) throw new HttpError(409, `Version ${latest?.version ?? 0} is the latest now; only the latest version can be edited. Reload to see it.`);
  const letter = input.letter === "A" || input.letter === "NA" ? input.letter : latest?.letter;
  const fields = {
    letter: letter as Letter,
    rationale: String(input.rationale ?? "").replace(/\r\n/g, "\n").trim(),
    functions: cleanList(input.functions), processes: cleanList(input.processes),
  };
  if (!latest && (!letter || !fields.rationale || !fields.functions.length || !fields.processes.length))
    throw new HttpError(400, "A first version needs a verdict, a rationale, functional areas and processes.");
  if (latest && sameContent(latest, fields)) throw new HttpError(400, "Nothing changed.");
  if (latest && letter !== latest.letter && fields.rationale === latest.rationale) throw new HttpError(400, "A changed verdict needs a changed rationale that says why.");
  await prisma.verdictText.create({ data: { regulationId: l.node.regulationId, regNodeId, version: base + 1, by: actor.name, ...fields } })
    .catch(() => { throw new HttpError(409, "Someone saved a newer version a moment ago. Reload to see it."); });
  await signOff(regNodeId, l.node.regulationId, actor.name);
  return getVerdictTexts(regNodeId, actor);
}

/**
 * Verifying an article whose only version the model wrote: the person takes the version over as it stands. It
 * keeps its number and every value and becomes theirs, so the article counts as verified and runs over the whole
 * regulation leave it alone, as after an edit. Later checks that say the same thing propose nothing (sync).
 */
export async function verifyVersion(regNodeId: string, actor: Actor) {
  const l = await load(regNodeId);
  requireEdit(actor, l);
  const { current, pending } = await stackOf(regNodeId);
  if (pending) throw new HttpError(409, "A proposal waits on this article. Accept or dismiss it first.");
  if (current.length !== 1 || current[0].by !== MODEL)
    throw new HttpError(409, "Only an article whose only version the model wrote can be verified this way. Edit the latest version instead.");
  await prisma.verdictText.update({ where: { id: current[0].id }, data: { by: actor.name, decidedBy: actor.name, decidedAt: new Date() } });
  await signOff(regNodeId, l.node.regulationId, actor.name);
  return getVerdictTexts(regNodeId, actor);
}

/**
 * Verifies every clear "does not apply" at once: the person takes over the model's only version, as verifyVersion
 * does for one article. Articles with more versions, a waiting proposal or a stale row are left for a look each.
 */
export async function verifyAllClear(regulationId: string, by: string) {
  const ctx = await loadContext(regulationId);
  const map = await rowsByArticle(regulationId);
  await latestVersions(ctx, map); // stacks are written when read: bring every article's in line first
  const texts = await prisma.verdictText.findMany({ where: { regulationId, status: { in: ["current", "proposal"] } } });
  let count = 0;
  for (const n of ctx.assessable) {
    const rows = map.get(n.id) ?? [];
    if (!rows.length || rows.some((r) => r.stale)) continue;
    const stack = texts.filter((t) => t.regNodeId === n.id);
    if (stack.length !== 1 || stack[0].status !== "current" || stack[0].by !== MODEL) continue;
    const company = rows.find((r) => r.key === "company");
    // only the clear "does not apply" cases with high confidence qualify for bulk verification
    if (!company || (company.humanState ?? company.aiState) !== "not" || company.confidence !== "high") continue;
    await prisma.verdictText.update({ where: { id: stack[0].id }, data: { by, decidedBy: by, decidedAt: new Date() } });
    await signOff(n.id, regulationId, by);
    count++;
  }
  return { verified: count };
}

/**
 * Has the model check this one article again. For an article a person edited last, this is the only way back to
 * the model: runs over the whole regulation skip it, and the result arrives as a proposal.
 */
export async function recheckArticle(regNodeId: string, actor: Actor) {
  const l = await load(regNodeId);
  requireEdit(actor, l);
  if (!actor.lead && !(await stackOf(regNodeId)).editedBy)
    throw new HttpError(403, `${actor.name} can re-check an article here only after a person edited its verdict. The owner of the assessment re-checks the others.`);
  await checkArticle(regNodeId);
  return getVerdictTexts(regNodeId, actor);
}

/** Confirming the waiting proposal makes it the next version, confirmed; dismissing it keeps it out of the stack. */
export async function decideProposal(regNodeId: string, confirm: boolean, actor: Actor) {
  const l = await load(regNodeId);
  requireEdit(actor, l);
  const { current, pending } = await stackOf(regNodeId);
  if (!pending) throw new HttpError(409, "There is no proposal waiting. Reload to see the latest state.");
  if (confirm) await signOff(regNodeId, l.node.regulationId, actor.name);
  await prisma.verdictText.update({
    where: { id: pending.id },
    data: confirm
      ? { status: "current", version: (current[0]?.version ?? 0) + 1, decidedBy: actor.name, decidedAt: new Date() }
      : { status: "dismissed", decidedBy: actor.name, decidedAt: new Date() },
  });
  return getVerdictTexts(regNodeId, actor);
}
