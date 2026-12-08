/**
 * Who may see and do what.
 *
 * Two roles. The lead owns the assessment and sees and does everything. A function owner sees only what concerns
 * the functions that name them as owner in the organisation data, and may only decide on those rows and answer
 * the questions addressed to them.
 *
 * This is not security: the prototype has no login, the user comes from the persona switch in the top bar.
 * The rules are enforced here, on the server, so that a real login only has to replace `actorOf`.
 */
import type { Request } from "express";
import { prisma } from "@hlia/db";
import { PERSONAS, functionKey } from "@hlia/shared";
import { HttpError } from "./org";
import type { TreeNode } from "./tree";

export type Actor = {
  id: string; name: string; title: string; lead: boolean;
  functions: Array<{ id: string; name: string; unitId: string; unitName: string; group: boolean }>;
  functionIds: Set<string>; unitIds: Set<string>;
};

export async function actorOf(req: Request): Promise<Actor> {
  // a plain download link cannot send a header, so the export passes the user in the query
  const id = String(req.header("x-user") ?? req.query.user ?? PERSONAS[0].id);
  const p = PERSONAS.find((x) => x.id === id) ?? PERSONAS[0];
  if (p.role === "lead") return { id: p.id, name: p.name, title: p.title, lead: true, functions: [], functionIds: new Set(), unitIds: new Set() };
  const fns = await prisma.orgFunction.findMany({ where: { ownerName: p.name, status: "confirmed" }, orderBy: { order: "asc" } });
  const units = await prisma.orgUnit.findMany({ where: { id: { in: fns.map((f) => f.unitId) } } });
  const functions = fns.map((f) => {
    const u = units.find((x) => x.id === f.unitId);
    return { id: f.id, name: f.name, unitId: f.unitId, unitName: u?.name ?? f.unitId, group: u?.kind === "group" };
  });
  return { id: p.id, name: p.name, title: p.title, lead: false, functions, functionIds: new Set(fns.map((f) => f.id)), unitIds: new Set(fns.map((f) => f.unitId)) };
}

export function requireLead(a: Actor, what: string) {
  if (!a.lead) throw new HttpError(403, `${a.name} is a function owner and cannot ${what}. Only the owner of the assessment can.`);
}

/** A row of the tree a person may decide on: everything for the lead; own function and its processes for an owner. */
export function mayDecide(a: Actor, key: string) {
  if (a.lead) return true;
  if (key.startsWith("f:")) return a.functionIds.has(key.slice(2));
  if (key.startsWith("p:")) return a.functionIds.has(key.split(":")[1]);
  return false;
}

export function requireRow(a: Actor, key: string) {
  if (!mayDecide(a, key)) throw new HttpError(403, `${a.name} can only decide on rows of their own function.`);
}

/** The tree as this person sees it: an owner gets the company row, their unit and their function with its processes. */
export function viewOf(a: Actor, tree: TreeNode): TreeNode {
  const mark = (n: TreeNode): TreeNode => ({ ...n, canEdit: mayDecide(a, n.key), children: n.children.map(mark) });
  if (a.lead) return mark(tree);
  const units = tree.children.filter((u) => a.unitIds.has(u.key.slice(2)))
    .map((u) => ({ ...u, canCheckBranch: false, children: u.children.filter((f) => a.functionIds.has(f.key.slice(2))) }));
  return mark({ ...tree, canCheckBranch: false, children: units });
}

/** The function rows of one article that belong to this owner. */
export function ownRows(a: Actor, tree: TreeNode): TreeNode[] {
  return tree.children.flatMap((u) => u.children).filter((f) => a.functionIds.has(f.key.slice(2)));
}

/**
 * A question is addressed to an owner when it names their kind of function ("Legal Department" = "Legal") and concerns
 * their unit or the whole company. A group function (Legal, Privacy, ...) serves every unit, so its owner also gets
 * the questions about any unit that name that kind of function.
 */
export function addressedTo(a: Actor, q: { askFunction: string | null; unitId: string | null }) {
  if (a.lead) return true;
  if (!q.askFunction) return false;
  const ask = q.askFunction.toLowerCase();
  const askKey = functionKey(q.askFunction);
  return a.functions.some((f) => {
    const sameFunction = f.name.toLowerCase() === ask || functionKey(f.name) === askKey;
    return sameFunction && (q.unitId === null || f.group || q.unitId === f.unitId);
  });
}
