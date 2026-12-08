/**
 * Who may see and do what.
 *
 * Three roles. The lead owns the assessment and sees and does everything. A function owner sees only what concerns
 * the functions that name them as owner in the organisation data, and may only decide on those rows and answer
 * the questions addressed to them. A unit owner sees every function of one business unit.
 *
 * This is not security: the prototype has no login, the user comes from the persona switch in the top bar.
 * The rules are enforced here, on the server, so that a real login only has to replace `actorOf`.
 */
import type { Request } from "express";
import { prisma } from "@hlia/db";
import { PERSONAS, sameFunction } from "@hlia/shared";
import { HttpError } from "./org";
import type { TreeNode } from "./tree";

export type Actor = {
  id: string; name: string; title: string; lead: boolean;
  functions: Array<{ id: string; name: string; unitId: string; unitName: string; group: boolean }>;
  functionIds: Set<string>; unitIds: Set<string>;
  /** the business unit a unit owner owns; null for the lead and for function owners */
  unitName: string | null;
};

export async function actorOf(req: Request): Promise<Actor> {
  // a plain download link cannot send a header, so the export passes the user in the query
  const id = String(req.header("x-user") ?? req.query.user ?? PERSONAS[0].id);
  const p = PERSONAS.find((x) => x.id === id) ?? PERSONAS[0];
  if (p.role === "lead") return { id: p.id, name: p.name, title: p.title, lead: true, functions: [], functionIds: new Set(), unitIds: new Set(), unitName: null };
  if (p.role === "unit") {
    // a unit owner acts for the whole business unit, so every confirmed function in it is theirs
    const unit = await prisma.orgUnit.findFirst({ where: { kind: "unit", name: p.unit, status: "confirmed" } });
    const fns = unit ? await prisma.orgFunction.findMany({ where: { unitId: unit.id, status: "confirmed" }, orderBy: { order: "asc" } }) : [];
    const unitName = unit?.name ?? p.unit;
    const functions = fns.map((f) => ({ id: f.id, name: f.name, unitId: f.unitId, unitName, group: false }));
    return { id: p.id, name: p.name, title: p.title, lead: false, functions, functionIds: new Set(fns.map((f) => f.id)), unitIds: new Set(unit ? [unit.id] : []), unitName };
  }
  const fns = await prisma.orgFunction.findMany({ where: { ownerName: p.name, status: "confirmed" }, orderBy: { order: "asc" } });
  const units = await prisma.orgUnit.findMany({ where: { id: { in: fns.map((f) => f.unitId) } } });
  const functions = fns.map((f) => {
    const u = units.find((x) => x.id === f.unitId);
    return { id: f.id, name: f.name, unitId: f.unitId, unitName: u?.name ?? f.unitId, group: u?.kind === "group" };
  });
  return { id: p.id, name: p.name, title: p.title, lead: false, functions, functionIds: new Set(fns.map((f) => f.id)), unitIds: new Set(fns.map((f) => f.unitId)), unitName: null };
}

export function requireLead(a: Actor, what: string) {
  if (!a.lead) throw new HttpError(403, `${a.name} does not own the assessment and cannot ${what}. Only the owner of the assessment can.`);
}

/**
 * A row of the tree a person may decide on: everything for the lead; own function and its processes for a function
 * owner; additionally the unit row itself for a unit owner.
 */
export function mayDecide(a: Actor, key: string) {
  if (a.lead) return true;
  if (key.startsWith("u:")) return a.unitName !== null && a.unitIds.has(key.slice(2));
  if (key.startsWith("f:")) return a.functionIds.has(key.slice(2));
  if (key.startsWith("p:")) return a.functionIds.has(key.split(":")[1]);
  return false;
}

export function requireRow(a: Actor, key: string) {
  if (!mayDecide(a, key)) throw new HttpError(403, `${a.name} can only decide on rows of their own function or unit.`);
}

/** The tree as this person sees it: an owner gets the company row, their unit and their functions with their processes. */
export function viewOf(a: Actor, tree: TreeNode): TreeNode {
  const mark = (n: TreeNode): TreeNode => ({ ...n, canEdit: mayDecide(a, n.key), children: n.children.map(mark) });
  // A unit that applies can have its branch run when a row in it still needs an answer: the unit row itself
  // or a row below it was never checked or became stale. A checked unit whose rows all stand is not offered
  // again, because a second run would only repeat the answer it already has. When the company row is stale,
  // the article-level re-check is the action that settles it, not one branch.
  const due = (u: TreeNode) => {
    if (tree.stale || u.blocked || u.effective !== "applies") return false;
    let needs = false;
    const visit = (n: TreeNode) => {
      if (needs || n.blocked) return;
      if (n.stale || !n.ai || n.ai.state === "unchecked") { needs = true; return; }
      n.children.forEach(visit);
    };
    visit(u);
    return needs;
  };
  if (a.lead) return mark({ ...tree, children: tree.children.map((u) => ({ ...u, canCheckBranch: due(u) })) });
  const units = tree.children.filter((u) => a.unitIds.has(u.key.slice(2)))
    .map((u) => ({ ...u, canCheckBranch: a.unitName !== null && due(u), children: u.children.filter((f) => a.functionIds.has(f.key.slice(2))) }));
  return mark({ ...tree, canCheckBranch: false, children: units });
}

/** The function rows of one article that belong to this owner. */
export function ownRows(a: Actor, tree: TreeNode): TreeNode[] {
  return tree.children.flatMap((u) => u.children).filter((f) => a.functionIds.has(f.key.slice(2)));
}

/**
 * Signing off an article: the lead always may, and so may the owner of a function that applies to this
 * article (whether leading or contributing). A function that does not apply (blocked or excluded) does not
 * count: an owner who decided their function out of the article cannot sign it off.
 */
export function mayVerify(a: Actor, tree: TreeNode): boolean {
  if (a.lead) return true;
  return ownRows(a, tree).some((f) => !f.blocked && f.effective === "applies");
}

/**
 * A question is addressed to an owner when it names their kind of function ("Legal Department" = "Legal") and concerns
 * their unit or the whole company. A group function (Legal, Privacy, ...) serves every unit, so its owner also gets
 * the questions about any unit that name that kind of function.
 */
export function addressedTo(a: Actor, q: { askFunction: string | null; unitId: string | null }) {
  if (a.lead) return true;
  if (!q.askFunction) return false;
  return a.functions.some((f) => sameFunction(q.askFunction, f.name) && (q.unitId === null || f.group || q.unitId === f.unitId));
}
