/**
 * Hand-off: what the assessment hands to the function owners and to the Detailed SOP Compliance Assessment.
 * Everything here is derived from the effective tree (human decision first, model verdict otherwise).
 */
import { prisma } from "@hlia/db";
import { runTask } from "../llm";
import { handoffScope, notification } from "../llm/prompts";
import { loadContext } from "./context";
import { HttpError } from "./org";
import { openQuestions } from "./review";
import type { Actor } from "./access";
import { buildTree, editedLetters, letterOf, rowsByArticle } from "./tree";

type ArticleRef = { id: string; label: string; title: string };
type FnItem = ArticleRef & { lead: boolean; reason: string; nature: string; verified: boolean; processes: Array<{ id: string; name: string; reason: string }> };

/** For a function owner the hand-off holds only their functions and the processes those functions own. */
export async function buildHandoff(regulationId: string, actor?: Actor) {
  const only = actor && !actor.lead ? actor.functionIds : null;
  const ctx = await loadContext(regulationId);
  const map = await rowsByArticle(regulationId);
  const edited = await editedLetters(regulationId);
  const reviewed = new Set((await prisma.articleReview.findMany({ where: { regulationId } })).map((r) => r.regNodeId));

  const functions = new Map<string, { functionId: string; unitId: string; unitName: string; name: string; ownerName: string; items: FnItem[] }>();
  const processes = new Map<string, {
    id: string; name: string; group: string; description: string; sops: Array<{ id: string; title: string }>;
    units: Set<string>; functions: Set<string>; articles: Array<ArticleRef & { reason: string; unitName: string; nature: string }>;
  }>();
  const counts = { applies: 0, not: 0, needsInfo: 0, unchecked: 0, verified: 0, total: ctx.assessable.length };

  for (const n of ctx.assessable) {
    const rows = map.get(n.id) ?? [];
    const tree = buildTree(ctx, rows);
    const letter = edited.get(n.id) ?? letterOf(tree);
    if (letter === "A") counts.applies++; else if (letter === "NA") counts.not++; else if (letter === "?") counts.needsInfo++; else counts.unchecked++;
    if (reviewed.has(n.id)) counts.verified++;
    if (letter !== "A" || tree.effective !== "applies") continue;
    const nature = tree.extra?.nature ?? "obligation";
    const ref = { id: n.id, label: n.label, title: n.title };
    for (const unit of tree.children) {
      if (unit.blocked || unit.effective !== "applies") continue;
      for (const fn of unit.children) {
        if (fn.effective !== "applies") continue;
        const fnId = fn.key.slice(2);
        if (only && !only.has(fnId)) continue;
        const entry = functions.get(fnId) ?? { functionId: fnId, unitId: unit.key.slice(2), unitName: unit.label, name: fn.label, ownerName: fn.extra?.ownerName ?? "", items: [] as FnItem[] };
        const procs = fn.children.filter((p) => p.effective === "applies").map((p) => ({ id: p.extra.processId as string, name: p.label.replace(/^\S+\s/, ""), reason: p.ai?.reason ?? "" }));
        entry.items.push({ ...ref, lead: !!fn.extra?.lead, reason: fn.ai?.reason ?? "", nature, verified: reviewed.has(n.id), processes: procs });
        functions.set(fnId, entry);
        for (const p of procs) {
          const def = ctx.processes.find((x) => x.id === p.id)!;
          const pe = processes.get(p.id) ?? {
            id: p.id, name: def.name, group: def.group, description: def.description,
            sops: ctx.sopsOf(p.id).map((s) => ({ id: s.id, title: s.title })), units: new Set<string>(), functions: new Set<string>(), articles: [],
          };
          pe.units.add(unit.label);
          pe.functions.add(fn.label);
          pe.articles.push({ ...ref, reason: p.reason, unitName: unit.label, nature });
          processes.set(p.id, pe);
        }
      }
    }
  }

  const questions = await openQuestions(regulationId, actor);
  if (only) counts.applies = new Set([...functions.values()].flatMap((f) => f.items.map((i) => i.id))).size;
  const processList = [...processes.values()].map((p) => {
    const distinct = new Map<string, ArticleRef & { reason: string; nature: string; units: string[] }>();
    for (const a of p.articles) {
      const d = distinct.get(a.id) ?? { id: a.id, label: a.label, title: a.title, reason: a.reason, nature: a.nature, units: [] };
      if (!d.units.includes(a.unitName)) d.units.push(a.unitName);
      distinct.set(a.id, d);
    }
    return { id: p.id, name: p.name, group: p.group, description: p.description, sops: p.sops, units: [...p.units], functions: [...p.functions], articles: [...distinct.values()] };
  }).sort((a, b) => b.articles.length - a.articles.length || a.id.localeCompare(b.id));

  return {
    regulation: ctx.regulationIn, company: ctx.companyName, scopeName: ctx.scopeName, counts,
    functions: [...functions.values()].map((f) => ({
      ...f, leadCount: f.items.filter((i) => i.lead).length,
      questions: questions.filter((q) => !q.answer && q.askFunction && q.askFunction.toLowerCase() === f.name.toLowerCase() && (q.unitId === null || q.unitId === f.unitId)).map((q) => q.question),
    })),
    processes: processList,
    sopCount: new Set(processList.flatMap((p) => p.sops.map((s) => s.id))).size,
    openQuestions: questions.filter((q) => !q.answer).length,
  };
}

/** S5: the scope text for a Detailed SOP Compliance Assessment project on one process. */
export async function projectProposal(regulationId: string, processId: string) {
  const handoff = await buildHandoff(regulationId);
  const p = handoff.processes.find((x) => x.id === processId);
  if (!p) throw new HttpError(404, "No article reaches this process.");
  const out = await runTask(handoffScope, {
    regulation: handoff.regulation, company: handoff.company, scopeName: handoff.scopeName,
    process: { id: p.id, name: p.name, description: p.description }, units: p.units,
    articles: p.articles.map((a) => ({ label: a.label, title: a.title, reason: a.reason })),
  });
  return {
    name: `${handoff.regulation.shortTitle}: ${p.id} ${p.name}`,
    regulation: handoff.regulation.title, process: { id: p.id, name: p.name },
    sections: p.articles.map((a) => `${a.label} ${a.title}`.trim()), sops: p.sops, units: p.units,
    processScope: out.processScope,
  };
}

/** S6: the message to one function owner. Returned as a draft; a person copies it into their own mail. The app sends nothing. */
export async function draftNotification(regulationId: string, functionId: string, sender: string) {
  const handoff = await buildHandoff(regulationId);
  const f = handoff.functions.find((x) => x.functionId === functionId);
  if (!f) throw new HttpError(404, "No article reaches this function.");
  const out = await runTask(notification, {
    regulation: handoff.regulation, sender, owner: f.ownerName || `Owner of ${f.name}`, functionName: f.name, unitName: f.unitName,
    items: f.items.map((i) => ({ label: i.label, title: i.title, lead: i.lead, processes: i.processes.map((p) => `${p.id} ${p.name}`) })),
    questions: f.questions,
  });
  return { toName: f.ownerName || `Owner of ${f.name}`, toFunction: `${f.name}, ${f.unitName}`, subject: out.subject, body: out.body };
}
