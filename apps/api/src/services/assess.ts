/**
 * The layered article check (spec section 5.4):
 *   layer 0  company        S2  model
 *   layer 1  business unit  S3  model
 *   layer 2  function       S4  model
 *   layer 3  process        S4  model
 * A layer is only checked where the layer above it applies. S4 is asked once per set of functions, not once
 * per unit: units that are organised the same way share the answer (see llm/prompts/branch-check.ts).
 * Human decisions on a node are never overwritten;
 * the model's verdict is stored beside them.
 *
 * What the company is under the regulation (provider, importer, above a size threshold, ...) is not a structure
 * of its own: it is a set of facts, given to S2 and S3 with the article.
 */
import { prisma } from "@hlia/db";
import type { OrgUnit, RegNode } from "@hlia/db";
import { questionKey, slug, type NodeState } from "@hlia/shared";
import { runTask } from "../llm";
import type { KnownQuestion } from "../llm/types";
import { branchCheck, companyCheck, unitCheck } from "../llm/prompts";
import { currentFactsSignature, factsSignature, type Ctx } from "./context";
import { answeredTopics, cleanQuestions, MAX_QUESTIONS } from "./questions";

const toState = (s: string): NodeState => (s === "applies" || s === "responsible" ? "applies" : s === "needs_info" ? "needs_info" : "not");

/** At most this many known questions go into one prompt; one topic is listed once. */
const MAX_KNOWN = 20;

/**
 * What the model is told about questions, and what the code folds new questions into, as one lookup per article:
 *  - known: the questions that are open now, per unit ("" for the company level). A model told which questions
 *    already exist words a gap the same way instead of in its own words every time. The answered ones need no
 *    listing: they are facts, and the model reads them there.
 *  - vocabulary: every topic in use in this regulation, answered or open, sorted. A new question whose topic names
 *    the same fact as one of these is stored under that topic (services/questions.ts).
 */
async function questionContext(ctx: Ctx): Promise<{ known: Map<string, KnownQuestion[]>; vocabulary: string[] }> {
  const rows = await prisma.nodeVerdict.findMany({
    where: { regulationId: ctx.regulation.id, layer: { in: ["company", "unit"] }, aiState: "needs_info" },
    select: { key: true, extra: true },
  });
  const known = new Map<string, KnownQuestion[]>();
  const vocabulary = new Set<string>(answeredTopics(ctx.facts));
  const add = (unitId: string, q: any) => {
    if (!q?.topic || !q?.question) return;
    vocabulary.add(slug(q.topic));
    if (ctx.answeredQuestions.has(questionKey(q, unitId || null)) || ctx.answeredQuestions.has(questionKey({ question: q.question }, unitId || null))) return;
    const list = known.get(unitId) ?? [];
    if (list.length < MAX_KNOWN && !list.some((x) => x.topic === q.topic)) list.push({ topic: q.topic, question: q.question });
    known.set(unitId, list);
  };
  for (const q of ((ctx.scopeCheck?.openQuestions as any[]) ?? [])) add("", q);
  for (const r of rows) {
    const unitId = r.key === "company" ? "" : r.key.startsWith("u:") ? r.key.slice(2) : null;
    if (unitId === null) continue;
    for (const q of ((r.extra as any)?.openQuestions ?? []) as any[]) add(unitId, q);
  }
  return { known, vocabulary: [...vocabulary].sort() };
}

type AiData = { aiState: NodeState; aiBy?: "model" | "rule"; aiReason?: string; citedFactIds?: string[]; confidence?: string | null; extra?: any };

export type AssessOptions = {
  /** Only re-check the branches of these units (functions and processes). Skips layers 0 and 1. */
  unitIds?: string[];
};

export async function assessArticle(ctx: Ctx, node: RegNode, opts: AssessOptions = {}): Promise<void> {
  const regulationId = ctx.regulation.id;
  const existing = await prisma.nodeVerdict.findMany({ where: { regNodeId: node.id } });
  const human = new Map(existing.filter((r) => r.humanState).map((r) => [r.key, r.humanState as NodeState]));
  const ai = new Map(existing.map((r) => [r.key, r.aiState as NodeState]));
  const eff = (key: string): NodeState => human.get(key) ?? ai.get(key) ?? "unchecked";
  const produced = new Set<string>();
  const article = ctx.toArticleIn(node);
  const factIds = new Set(ctx.facts.map((f) => f.id));
  const signatureAtStart = factsSignature(ctx.facts);

  const write = async (key: string, layer: string, d: AiData) => {
    const data = {
      aiState: d.aiState, aiBy: d.aiBy ?? "model", aiReason: d.aiReason ?? "",
      citedFactIds: (d.citedFactIds ?? []).filter((id) => factIds.has(id)), // unknown fact ids are dropped (grounding rule 3)
      confidence: d.confidence ?? null, extra: d.extra ?? {}, stale: false,
    };
    await prisma.nodeVerdict.upsert({
      where: { regNodeId_key: { regNodeId: node.id, key } },
      create: { regulationId, regNodeId: node.id, key, layer, ...data },
      update: data,
    });
    ai.set(key, d.aiState);
    produced.add(key);
  };

  let nature = (existing.find((r) => r.key === "company")?.extra as any)?.nature ?? "obligation";
  const { known, vocabulary } = await questionContext(ctx);

  // ------------------------------------------------------------ layers 0 and 1
  if (!opts.unitIds) {
    const regulationFacts = ctx.regulationFacts.map(ctx.toFactIn);
    const cc = await runTask(companyCheck, {
      regulation: ctx.regulationIn, company: ctx.companyName, article, regulationFacts,
      facts: ctx.generalFacts.filter((f) => f.unitId === null).map(ctx.toFactIn),
      knownQuestions: known.get("") ?? [],
    }, { regNodeId: node.id });
    nature = cc.nature;
    await write("company", "company", {
      aiState: toState(cc.state), aiReason: cc.reason, citedFactIds: cc.citedFactIds, confidence: cc.confidence,
      extra: { nature: cc.nature, landsIn: cc.landsIn, addressee: cc.addressee, openQuestions: cleanQuestions(cc.openQuestions, { state: cc.state, max: MAX_QUESTIONS.company, vocabulary }) },
    });

    if (eff("company") === "applies") {
      // a person brought the company back although the model greyed it: nothing says where the article lands
      const broughtBack = toState(cc.state) !== "applies";
      const candidates: OrgUnit[] = [];
      for (const unit of ctx.units) {
        const isGroup = unit.kind === "group";
        const lands = broughtBack || cc.landsIn.includes(isGroup ? "group_functions" : "business_units");
        if (lands) candidates.push(unit);
        else await write(`u:${unit.id}`, "unit", {
          aiState: "not", aiBy: "rule",
          aiReason: isGroup ? "The company-level check places this article with the business units, not at group level." : "The company-level check places this article at group level, not with the business units.",
        });
      }

      if (candidates.length) {
        const uc = await runTask(unitCheck, {
          regulation: ctx.regulationIn, company: ctx.companyName, article, nature: cc.nature, companyReason: cc.reason, regulationFacts,
          units: candidates.map((u) => ({ unitId: u.id, name: u.name, kind: u.kind, facts: ctx.factsOf(u.id), knownQuestions: known.get(u.id) ?? [] })),
        }, { regNodeId: node.id });
        for (const c of candidates) {
          const r = uc.units.find((u) => u.unitId === c.id);
          await write(`u:${c.id}`, "unit", r
            ? { aiState: toState(r.state), aiReason: r.reason, citedFactIds: r.citedFactIds, confidence: r.confidence, extra: { openQuestions: cleanQuestions(r.openQuestions, { state: r.state, max: MAX_QUESTIONS.unit, vocabulary }) } }
            : { aiState: "unchecked", aiReason: "The model returned no verdict for this unit." });
        }
      }
    }
  }

  // ------------------------------------------------------------ layers 2 and 3
  const companyOk = eff("company") === "applies";
  const branchUnits = ctx.units.filter((u) => (opts.unitIds ? opts.unitIds.includes(u.id) : true) && companyOk && eff(`u:${u.id}`) === "applies");
  for (const unit of branchUnits) {
    const fns = ctx.functionsOf(unit.id);
    if (!fns.length) continue;
    // The model sees a function under an id that is the same in every unit: its kind ("rd"), numbered when a unit
    // has two of a kind. Two units with the same functions then send the same input and share one stored answer.
    const seen = new Map<string, number>();
    const ref = new Map(fns.map((f) => {
      const n = (seen.get(f.key) ?? 0) + 1;
      seen.set(f.key, n);
      return [f.id, n === 1 ? f.key : `${f.key}-${n}`];
    }));
    const bc = await runTask(branchCheck, {
      regulation: ctx.regulationIn, company: ctx.companyName, article, nature, unitKind: unit.kind,
      functions: fns.map((f) => ({
        functionId: ref.get(f.id)!, key: f.key, name: f.name,
        processes: ctx.processesOf(f.key).map((p) => ({ processId: p.id, name: p.name, description: p.description })),
      })),
      // a reviewer's decision is part of the input: a unit with an override asks its own question
      forcedFunctionIds: fns.filter((f) => human.get(`f:${f.id}`) === "applies").map((f) => ref.get(f.id)!),
    }, { regNodeId: node.id });
    // a question belongs to the function it names; the limit and the topics are the code's, not the model's
    const branchQuestions = cleanQuestions(bc.openQuestions, { max: MAX_QUESTIONS.branch, vocabulary });

    for (const f of fns) {
      const r = bc.functions.find((x) => x.functionId === ref.get(f.id));
      const fKey = `f:${f.id}`;
      await write(fKey, "function", r
        ? { aiState: toState(r.state), aiReason: r.reason, confidence: r.confidence, extra: { lead: r.lead, openQuestions: branchQuestions.filter((q) => q.askFunction === f.name) } }
        : { aiState: "unchecked", aiReason: "The model returned no verdict for this function." });
      if (eff(fKey) !== "applies") continue;
      const own = new Set(ctx.processesOf(f.key).map((p) => p.id));
      for (const p of ctx.processesOf(f.key)) {
        // a process may only appear under its owning function (validation beyond the schema)
        const picked = r?.processes.find((x) => x.processId === p.id && own.has(x.processId));
        await write(`p:${f.id}:${p.id}`, "process", { aiState: picked ? "applies" : "not", aiReason: picked?.reason ?? "" });
      }
    }
  }

  // ------------------------------------------------------------ remove verdicts below nodes that no longer apply
  const inPartialScope = (key: string) => {
    if (!opts.unitIds) return true;
    const fnIds = new Set(ctx.functions.filter((f) => opts.unitIds!.includes(f.unitId)).map((f) => f.id));
    if (key.startsWith("f:")) return fnIds.has(key.slice(2));
    if (key.startsWith("p:")) return fnIds.has(key.split(":")[1]);
    return false;
  };
  for (const row of existing) {
    if (produced.has(row.key) || !inPartialScope(row.key)) continue;
    if (row.humanState) await prisma.nodeVerdict.update({ where: { id: row.id }, data: { aiState: "unchecked", aiReason: "", stale: false } });
    else await prisma.nodeVerdict.delete({ where: { id: row.id } });
  }
  // If a fact changed while this article was being checked, the verdicts were made from the old set.
  // They stay visible but marked stale, so the next re-check picks them up: this also covers an
  // answer entered during a run, for the few articles that were already in flight.
  const changedDuringCheck = signatureAtStart !== await currentFactsSignature(regulationId);
  if (changedDuringCheck) {
    await prisma.nodeVerdict.updateMany({
      where: { regNodeId: node.id, ...(opts.unitIds ? { key: { in: [...produced] } } : {}) },
      data: { stale: true },
    });
  } else if (!opts.unitIds) {
    await prisma.nodeVerdict.updateMany({ where: { regNodeId: node.id }, data: { stale: false } });
  }

  // a verification covers the verdicts as they were: if a re-check changed any of them, a person has to look again
  const before = new Map(existing.map((r) => [r.key, r.humanState ?? r.aiState]));
  const after = await prisma.nodeVerdict.findMany({ where: { regNodeId: node.id }, select: { key: true, aiState: true, humanState: true } });
  const changed = after.length !== before.size || after.some((r) => before.get(r.key) !== (r.humanState ?? r.aiState));
  if (changed) await prisma.articleReview.deleteMany({ where: { regNodeId: node.id } });
}
