import { Router, type Request, type Response, type NextFunction } from "express";
import { prisma } from "@hlia/db";
import { PERSONAS } from "@hlia/shared";
import { env } from "../env";
import { getProvider } from "../llm";
import type { TaskName } from "../llm/types";
import * as prompts from "../llm/prompts";
import * as org from "../services/org";
import * as scope from "../services/scope";
import * as review from "../services/review";
import * as runs from "../services/run";
import * as handoff from "../services/handoff";
import * as verdictText from "../services/verdict-text";
import { exportWorkbook } from "../services/export";
import { loadContext } from "../services/context";
import { regulationStatus } from "../services/tree";
import { actorOf, requireLead, requireRow } from "../services/access";

const h = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
  fn(req, res).then((data) => { if (!res.headersSent) res.json(data ?? { ok: true }); }).catch(next);

/** No login in the prototype: the persona switch in the top bar sends the acting person. This is their name, for signatures. */
const who = (req: Request) => {
  const id = String(req.header("x-user") ?? req.query.user ?? PERSONAS[0].id);
  return (PERSONAS.find((p) => p.id === id) ?? PERSONAS[0]).name;
};
/** Everything that changes the assessment as a whole is for its owner. The rules are in services/access.ts. */
const leadOnly = (what: string) => (req: Request, _res: Response, next: NextFunction) =>
  actorOf(req).then((a) => { requireLead(a, what); next(); }).catch(next);

export const api = Router();

// ------------------------------------------------------------ meta
api.get("/meta", h(async () => {
  const p = getProvider();
  return {
    provider: p.name, model: p.model, personas: PERSONAS,
    prompts: Object.values(prompts).filter((d: any) => d?.task).map((d: any) => ({ task: d.task, version: d.version, system: d.system, model: p.modelFor(d.task as TaskName) })),
  };
}));

// ------------------------------------------------------------ regulations
api.get("/me", h(async (req) => { const a = await actorOf(req); return { id: a.id, name: a.name, title: a.title, lead: a.lead, unitName: a.unitName, functions: a.functions }; }));

api.get("/regulations", h(async () => {
  const regs = await prisma.regulation.findMany({ orderBy: { order: "asc" } });
  const out = [];
  for (const r of regs) {
    const [articles, annexes, check, run] = await Promise.all([
      prisma.regNode.count({ where: { regulationId: r.id, kind: "article" } }),
      prisma.regNode.count({ where: { regulationId: r.id, kind: "annex" } }),
      prisma.scopeCheck.count({ where: { regulationId: r.id } }),
      runs.latestRun(r.id),
    ]);
    out.push({ ...r, articles, annexes, scoped: check > 0, run: run ? { status: run.status, done: run.done, total: run.total } : null });
  }
  return out;
}));

api.get("/regulations/:id/toc", h(async (req) =>
  prisma.regNode.findMany({ where: { regulationId: req.params.id }, orderBy: { order: "asc" }, select: { id: true, parentId: true, kind: true, number: true, label: true, title: true, order: true } })));

api.get("/nodes/:id", h(async (req) => {
  const node = await prisma.regNode.findUnique({ where: { id: req.params.id } });
  if (!node) throw new org.HttpError(404, "Unknown article");
  return node;
}));
/** The passages of the article the latest company check rested on, and which model gave them. */
api.get("/nodes/:id/highlights", h(async (req) => {
  const v = await prisma.nodeVerdict.findUnique({ where: { regNodeId_key: { regNodeId: req.params.id, key: "company" } } });
  const call = await prisma.llmCall.findFirst({ where: { regNodeId: req.params.id, task: "company_check", ok: true }, orderBy: { createdAt: "desc" }, select: { provider: true, model: true, createdAt: true } });
  const quotes = v?.aiBy === "model" ? (((v.extra as any)?.quotes ?? []) as unknown[]).filter((q): q is string => typeof q === "string" && q.trim().length > 0) : [];
  return { quotes, provider: call?.provider ?? null, model: call?.model ?? null, at: v?.updatedAt ?? null };
}));

// ------------------------------------------------------------ organisation
api.get("/org", h(async () => org.getOrg()));
api.get("/org/demo-structure", h(async () => org.availableStructure().map((d) => ({ name: d.name, title: d.text.split("\n")[0].replace(/^#\s*/, "") }))));
api.post("/org/structure", leadOnly("load the company structure"), h(async (req) => {
  if (req.body.demo) {
    const file = org.availableStructure().find((d) => d.name === req.body.demo);
    if (!file) throw new org.HttpError(404, "Unknown demo structure file");
    return org.ingestStructure(file.name, file.text);
  }
  const { name, text } = req.body;
  if (!name || !text) throw new org.HttpError(400, "name and text are required");
  return org.ingestStructure(String(name), String(text));
}));
api.delete("/org/demo-structure/:name", leadOnly("remove sample structure files from the list"), h(async (req) => org.removeDemoFile("structure", req.params.name)));
api.get("/org/demo-docs", h(async () => org.availableDocs().map((d) => ({ name: d.name, size: d.text.length, title: d.text.split("\n")[0].replace(/^#\s*/, "") }))));
api.post("/org/documents", leadOnly("read documents into the organisation"), h(async (req) => {
  if (req.body.demo) {
    const doc = org.availableDocs().find((d) => d.name === req.body.demo);
    if (!doc) throw new org.HttpError(404, "Unknown demo document");
    return org.ingestDocument(doc.name, doc.text, who(req));
  }
  const { name, text } = req.body;
  if (!name || !text) throw new org.HttpError(400, "name and text are required");
  return org.ingestDocument(String(name), String(text), who(req));
}));
api.delete("/org/documents/:id", leadOnly("remove documents from the organisation"), h(async (req) => org.removeDocument(req.params.id)));
api.delete("/org/demo-docs/:name", leadOnly("remove sample documents from the list"), h(async (req) => org.removeDemoFile("document", req.params.name)));
api.get("/org/documents/:id", leadOnly("open internal documents"), h(async (req) => prisma.document.findUnique({ where: { id: req.params.id } })));
api.post("/org/proposals/accept-all", leadOnly("accept proposals"), h(async () => org.acceptAll()));
api.post("/org/proposals/:kind/:id", leadOnly("accept or reject proposals"), h(async (req) => org.reviewProposal(req.params.kind as any, req.params.id, req.body.action)));
api.patch("/org/proposals/:kind/:id", leadOnly("edit proposals"), h(async (req) => org.editProposal(req.params.kind as any, req.params.id, req.body ?? {}, who(req))));
api.post("/org/scope", leadOnly("change the scope of the assessment"), h(async (req) => ({ changed: await org.setScope(String(req.body.nodeId), !!req.body.inScope) })));
api.post("/org/reset", leadOnly("reset the organisation"), h(async () => org.resetAll()));

// A fact with a regulationId says how the company falls under that regulation; without one it is general.
api.post("/org/facts", leadOnly("add company facts"), h(async (req) => {
  const statement = String(req.body.statement ?? "").trim();
  if (!statement) throw new org.HttpError(400, "The statement is empty.");
  const fact = await org.createFact({ unitId: req.body.unitId ?? null, regulationId: req.body.regulationId ?? null, statement, status: "confirmed", source: { type: "manual", ref: who(req) } });
  await review.markStaleForFact(fact);
  return fact;
}));
api.patch("/org/facts/:id", leadOnly("change company facts"), h(async (req) => {
  const fact = await org.updateFact(req.params.id, String(req.body.statement ?? ""), who(req));
  await review.markStaleForFact(fact);
  return fact;
}));
api.delete("/org/facts/:id", leadOnly("remove company facts"), h(async (req) => {
  const fact = await prisma.fact.delete({ where: { id: req.params.id } });
  await review.markStaleForFact(fact);
}));
api.patch("/org/functions/:id", leadOnly("change function owners"), h(async (req) => prisma.orgFunction.update({ where: { id: req.params.id }, data: { ownerName: String(req.body.ownerName ?? "") } })));

// ------------------------------------------------------------ how the company falls under the regulation (once per regulation)
api.get("/regulations/:id/scope", h(async (req) => (await scope.getScope(req.params.id)) ?? { none: true }));
api.post("/regulations/:id/scope/run", leadOnly("start the check"), h(async (req) => scope.deriveRegulationFacts(req.params.id, who(req))));

// ------------------------------------------------------------ article checks
api.get("/regulations/:id/status", h(async (req) => {
  const run = await runs.latestRun(req.params.id);
  const hasOrg = await prisma.orgUnit.count({ where: { kind: "company" } });
  if (!hasOrg) return { articles: {}, counts: null, run };
  const ctx = await loadContext(req.params.id);
  const status = await regulationStatus(ctx, await actorOf(req));
  // a person wrote the latest verdict text of these articles: runs over the whole regulation leave them alone
  const edited = await verdictText.editedArticles(req.params.id);
  const articles = Object.fromEntries(Object.entries(status.articles).map(([id, a]) => [id, { ...a, edited: edited.has(id) }]));
  return { ...status, articles, run };
}));
api.post("/regulations/:id/runs", leadOnly("start the check"), h(async (req) => runs.startRun(req.params.id, req.body.mode === "stale" ? "stale" : "all", who(req))));
api.post("/runs/:id/pause", leadOnly("pause the check"), h(async (req) => runs.pauseRun(req.params.id)));
api.post("/runs/:id/resume", leadOnly("resume the check"), h(async (req) => runs.resumeRun(req.params.id)));
api.post("/runs/:id/stop", leadOnly("stop the check"), h(async (req) => runs.cancelRun(req.params.id)));

api.get("/nodes/:id/tree", h(async (req) => review.getArticleTree(req.params.id, await actorOf(req))));
api.post("/nodes/:id/verdicts", h(async (req) => {
  const state = req.body.state ?? null;
  if (state !== null && state !== "applies" && state !== "not") throw new org.HttpError(400, "state must be applies, not or null");
  const a = await actorOf(req);
  requireRow(a, String(req.body.key));
  return review.setHuman(req.params.id, String(req.body.key), state, a.name, String(req.body.comment ?? ""), a);
}));
api.post("/nodes/:id/check", h(async (req) => {
  const a = await actorOf(req);
  // the whole article is for the lead; an owner may have the model look at their own function or unit again
  if (req.body.key) requireRow(a, String(req.body.key)); else requireLead(a, "re-check an article");
  return review.checkArticle(req.params.id, req.body.key, a);
}));
api.post("/nodes/:id/verify", h(async (req) => {
  const a = await actorOf(req);
  return review.verifyArticle(req.params.id, a.name, req.body.verified !== false, a);
}));
// the final verdict of an article (rationale, functional areas, processes) as a stack of versions; an edit adds a version
api.get("/nodes/:id/verdict-text", h(async (req) => verdictText.getVerdictTexts(req.params.id, await actorOf(req))));
api.post("/nodes/:id/verdict-text", h(async (req) => verdictText.addVersion(req.params.id, Number(req.body.base), req.body ?? {}, await actorOf(req))));
// after a person's edit: the model looks at this article again and its text waits as a proposal to confirm or dismiss
api.post("/nodes/:id/verdict-text/recheck", h(async (req) => verdictText.recheckArticle(req.params.id, await actorOf(req))));
api.post("/nodes/:id/verdict-text/verify", h(async (req) => verdictText.verifyVersion(req.params.id, await actorOf(req))));
api.post("/nodes/:id/verdict-text/proposal", h(async (req) => verdictText.decideProposal(req.params.id, req.body.confirm === true, await actorOf(req))));
api.get("/nodes/:id/trace", h(async (req) => prisma.llmCall.findMany({ where: { regNodeId: req.params.id }, orderBy: { createdAt: "desc" }, take: 12 })));
api.post("/regulations/:id/verify-clear", leadOnly("verify articles"), h(async (req) => verdictText.verifyAllClear(req.params.id, who(req))));

api.get("/regulations/:id/questions", h(async (req) => review.openQuestions(req.params.id, await actorOf(req))));
api.post("/regulations/:id/questions/answer", h(async (req) => {
  const a = await actorOf(req);
  const question = String(req.body.question ?? ""), unitId = req.body.unitId ?? null;
  // the topic comes from the open question itself, not from the client
  const open = (await review.openQuestions(req.params.id)).find((q) => q.question === question && q.unitId === unitId);
  // an owner answers what was asked of their function, nothing else
  if (!a.lead && !(await review.openQuestions(req.params.id, a)).some((q) => q.question === question && q.unitId === unitId))
    throw new org.HttpError(403, `${a.name} can only answer questions addressed to their function or unit.`);
  return review.answerQuestion({ question, topic: open?.topic ?? null, answer: String(req.body.answer ?? ""), unitId, by: a.name });
}));

// ------------------------------------------------------------ hand-off
api.get("/regulations/:id/handoff", h(async (req) => handoff.buildHandoff(req.params.id, await actorOf(req))));
api.post("/regulations/:id/handoff/project", leadOnly("prepare projects"), h(async (req) => handoff.projectProposal(req.params.id, String(req.body.processId))));
api.post("/regulations/:id/handoff/draft", leadOnly("draft messages"), h(async (req) => handoff.draftNotification(req.params.id, String(req.body.functionId), who(req))));
api.get("/regulations/:id/export.xlsx", leadOnly("export the assessment"), async (req, res, next) => {
  try {
    const buf = await exportWorkbook(req.params.id);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${req.params.id}-impact-assessment.xlsx"`);
    res.send(buf);
  } catch (e) { next(e); }
});

api.get("/trace", h(async () => prisma.llmCall.findMany({ orderBy: { createdAt: "desc" }, take: 30, select: { id: true, task: true, provider: true, model: true, promptVersion: true, regNodeId: true, ok: true, ms: true, createdAt: true } })));
api.get("/trace/:id", h(async (req) => prisma.llmCall.findUnique({ where: { id: req.params.id } })));
api.get("/health", h(async () => ({ ok: true, provider: env.llmProvider })));
