/**
 * The layered article check (spec section 5.4):
 *   layer 0  company        S2  model
 *   layer 1  business unit  S3  model
 *   layer 2  function       S4  model
 *   layer 3  process        S4  model
 * A layer is only checked where the layer above it applies. S4 names the unit by default, so every unit gets
 * its own answer and each function's check-tree row explains the verdict for that unit. With
 * LLM_BRANCH_CHECK_UNIT_AGNOSTIC=1 it is asked once per set of functions: units organised the same way share
 * the answer (see llm/prompts/branch-check.ts).
 * Human decisions on a node are never overwritten;
 * the model's verdict is stored beside them.
 *
 * What the company is under the regulation (provider, importer, above a size threshold, ...) is not a structure
 * of its own: it is a set of facts, given to S2 and S3 with the article.
 */
import { prisma } from "@hlia/db";
import type { OrgUnit, RegNode } from "@hlia/db";
import { slug, type NodeState, type UnitCheckResult } from "@hlia/shared";
import { env } from "../env";
import { runTask } from "../llm";
import { branchCheck, branchCheckUnitAgnostic, companyCheck, unitCheck } from "../llm/prompts";
import { currentFactsSignature, factsSignature, type Ctx } from "./context";
import { answeredTopics, cleanQuestions, MAX_QUESTIONS, questionsForFunction } from "./questions";
import { SCOPE_NON_RESPONSIBLE_REASON, splitScopeBranch } from "./scope-branch";

const toState = (s: string): NodeState => (s === "applies" || s === "responsible" ? "applies" : s === "needs_info" ? "needs_info" : "not");

/**
 * Every topic in use in this regulation, answered or open: what the topic of a new question is folded into
 * (services/questions.ts). The list is what keeps a question's wording stable across articles and runs
 * without showing the model the questions that are open — a model that words the same fact's question
 * differently still gives a topic, and the two land on one question. Open questions grow with every answer,
 * so a step shown them could never be given a stored answer instead of a model call (D55 reuse).
 */
async function topicVocabulary(ctx: Ctx): Promise<string[]> {
  const rows = await prisma.nodeVerdict.findMany({
    where: { regulationId: ctx.regulation.id, layer: { in: ["company", "unit"] }, aiState: "needs_info" },
    select: { extra: true },
  });
  const topics = new Set<string>(answeredTopics(ctx.facts));
  const add = (q: any) => {
    if (!q?.topic || !q?.question) return;
    topics.add(slug(q.topic));
  };
  for (const q of ((ctx.scopeCheck?.openQuestions as any[]) ?? [])) add(q);
  for (const r of rows) for (const q of ((r.extra as any)?.openQuestions ?? []) as any[]) add(q);
  return [...topics].sort();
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
  // answers stored under an input this article asks again are returned from the database, not the
  // model (D55); counted so the article can report the calls it reused instead of making them
  let reused = 0;
  const onReuse = () => { reused += 1; };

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

  // the rationale the verdict states now, so the model keeps the words that still hold (services/verdict-text.ts)
  const latest = await prisma.verdictText.findFirst({ where: { regNodeId: node.id, status: "current" }, orderBy: { version: "desc" }, select: { rationale: true, by: true } });
  const current = latest?.rationale.trim() ? { text: latest.rationale, by: latest.by === "model" ? "model" as const : "person" as const } : null;

  let nature = (existing.find((r) => r.key === "company")?.extra as any)?.nature ?? "obligation";
  const vocabulary = await topicVocabulary(ctx);

  /** Stores what S3 said about these units: the row a branch check may need to settle before it runs. */
  const writeUnitRows = async (units: OrgUnit[], uc: UnitCheckResult) => {
    for (const c of units) {
      const r = uc.units.find((u) => u.unitId === c.id);
      await write(`u:${c.id}`, "unit", r
        ? { aiState: toState(r.state), aiReason: r.reason, citedFactIds: r.citedFactIds, confidence: r.confidence, extra: { openQuestions: cleanQuestions(r.openQuestions, { state: r.state, max: MAX_QUESTIONS.unit, vocabulary }) } }
        : { aiState: "unchecked", aiReason: "The model returned no verdict for this unit." });
    }
  };

  // ------------------------------------------------------------ layers 0 and 1
  if (!opts.unitIds) {
    const regulationFacts = ctx.regulationFacts.map(ctx.toFactIn);
    // The facts given here decide which rows a changed fact marks stale: keep services/stale-scope.ts in step (guard: llm/prompts/fact-readers.test.ts).
    const cc = await runTask(companyCheck, {
      regulation: ctx.regulationIn, company: ctx.companyName, article, regulationFacts, current,
      facts: ctx.generalFacts.filter((f) => f.unitId === null).map(ctx.toFactIn),
    }, { regNodeId: node.id }, onReuse);
    nature = cc.nature;
    await write("company", "company", {
      aiState: toState(cc.state), aiReason: cc.reason, citedFactIds: cc.citedFactIds, confidence: cc.confidence,
      extra: { nature: cc.nature, landsIn: cc.landsIn, addressee: cc.addressee, quotes: cc.quotes ?? [], openQuestions: cleanQuestions(cc.openQuestions, { state: cc.state, max: MAX_QUESTIONS.company, vocabulary }) },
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
        // Facts given here (a unit's own, plus the company-level ones for the group node) decide what services/stale-scope.ts marks.
        const uc = await runTask(unitCheck, {
          regulation: ctx.regulationIn, company: ctx.companyName, article, nature: cc.nature, companyReason: cc.reason, regulationFacts, current,
          units: candidates.map((u) => ({ unitId: u.id, name: u.name, kind: u.kind, facts: ctx.factsOf(u.id) })),
        }, { regNodeId: node.id }, onReuse);
        await writeUnitRows(candidates, uc);
      }
    }
  }

  // ------------------------------------------------------------ layers 2 and 3
  const companyOk = eff("company") === "applies";
  // A branch re-check also settles the unit rows the facts made stale, so the article is not left marked
  // after the branch it offered has run. S3 is one call for all stale branch units. A unit row the company
  // check placed by rule rests on the company row, not on the unit's facts, so it is made fresh with it.
  if (opts.unitIds && companyOk && !existing.find((r) => r.key === "company")?.stale) {
    const staleUnits = existing.filter((r) => r.layer === "unit" && r.stale);
    const modelUnits = staleUnits.filter((r) => r.aiBy !== "rule")
      .map((r) => ctx.units.find((u) => `u:${u.id}` === r.key))
      .filter((u): u is OrgUnit => !!u);
    if (modelUnits.length) {
      const companyRow = existing.find((r) => r.key === "company");
      const uc = await runTask(unitCheck, {
        regulation: ctx.regulationIn, company: ctx.companyName, article, nature, current,
        companyReason: companyRow?.aiReason ?? "",
        regulationFacts: ctx.regulationFacts.map(ctx.toFactIn),
        units: modelUnits.map((u) => ({ unitId: u.id, name: u.name, kind: u.kind, facts: ctx.factsOf(u.id) })),
      }, { regNodeId: node.id }, onReuse);
      await writeUnitRows(modelUnits, uc);
    }
    const ruleKeys = staleUnits.filter((r) => r.aiBy === "rule").map((r) => r.key);
    if (ruleKeys.length) {
      await prisma.nodeVerdict.updateMany({ where: { regNodeId: node.id, key: { in: ruleKeys } }, data: { stale: false } });
    }
  }
  const branchUnits = ctx.units.filter((u) => (opts.unitIds ? opts.unitIds.includes(u.id) : true) && companyOk && eff(`u:${u.id}`) === "applies");
  for (const unit of branchUnits) {
    const fns = ctx.functionsOf(unit.id);
    if (!fns.length) continue;
    // The model sees a function under an id that is the same in every unit: its kind ("rd"), numbered when a unit
    // has two of a kind. With the unit named those ids need not be unit-specific; with the unit-agnostic flag on,
    // two units with the same functions send the same input and share one stored answer.
    const seen = new Map<string, number>();
    const ref = new Map(fns.map((f) => {
      const n = (seen.get(f.key) ?? 0) + 1;
      seen.set(f.key, n);
      return [f.id, n === 1 ? f.key : `${f.key}-${n}`];
    }));
    // S4 is given no facts, so no fact marks a function or process row stale (services/stale-scope.ts). Giving it any changes that.
    // The unit is named by default, so each unit gets its own explanation; the flag restores the shared, unit-agnostic prompt.
    const forced = new Set(fns.filter((f) => human.get(`f:${f.id}`) === "applies").map((f) => f.id));
    // A scope or definition article has one answer for every function except the one that tracks the regulation:
    // only that function (and any a reviewer forced) goes to the model. Every other function gets one stored
    // sentence as a rule, so those rows cost nothing and read the same in every unit (services/scope-branch.ts).
    const scope = nature === "scope_or_definition" ? splitScopeBranch(fns, forced) : null;
    const asked = scope ? scope.model : fns;
    for (const f of scope?.notResponsible ?? []) {
      await write(`f:${f.id}`, "function", { aiState: "not", aiBy: "rule", aiReason: SCOPE_NON_RESPONSIBLE_REASON });
    }
    const bc = asked.length ? await runTask(env.branchCheckUnitAgnostic ? branchCheckUnitAgnostic : branchCheck, {
      regulation: ctx.regulationIn, company: ctx.companyName, article, nature,
      unitName: unit.name, unitKind: unit.kind,
      functions: asked.map((f) => ({
        functionId: ref.get(f.id)!, key: f.key, name: f.name,
        processes: ctx.processesOf(f.key).map((p) => ({ processId: p.id, name: p.name, description: p.description })),
      })),
      // a reviewer's decision is part of the input: a unit with an override asks its own question
      forcedFunctionIds: [...forced].map((id) => ref.get(id)!),
    }, { regNodeId: node.id }, onReuse) : null;
    // a question belongs to the function it names; the limit and the topics are the code's, not the model's
    const branchQuestions = cleanQuestions(bc?.openQuestions ?? [], { max: MAX_QUESTIONS.branch, vocabulary });

    for (const f of asked) {
      const r = bc?.functions.find((x) => x.functionId === ref.get(f.id));
      const fKey = `f:${f.id}`;
      const state = r ? toState(r.state) : "unchecked";
      await write(fKey, "function", r
        ? {
            aiState: state, aiReason: r.reason, confidence: r.confidence,
            extra: {
              lead: r.lead,
              // a question belongs with a needs_info verdict; the model may name the function by name,
              // key, id or slug, and all of them attach (services/questions.ts)
              openQuestions: state === "needs_info"
                ? questionsForFunction(branchQuestions, { name: f.name, ref: ref.get(f.id)! })
                : [],
            },
          }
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

  // the run's log shows what a re-check asked again and what it found stored (D55 reuse)
  if (reused) console.log(`[${regulationId}] ${node.label} — reused ${reused} stored answer(s), no model call`);
}
