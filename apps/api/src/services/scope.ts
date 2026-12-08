/**
 * S1, once per regulation: how the company falls under it, stated as facts.
 *
 * There is no role profile. "Philips is a provider" is a fact like "Philips is established in the Netherlands",
 * tagged with the regulation it is about. A person corrects it the way any fact is corrected, and every
 * article check reads it. A regulation that sorts companies by size or sector instead of roles needs nothing new.
 */
import { prisma } from "@hlia/db";
import { getProvider, modelLabel, runTask } from "../llm";
import { regulationFacts } from "../llm/prompts";
import { factText, loadContext } from "./context";
import { assertReady, createFact } from "./org";
import { answeredTopics, cleanQuestions, MAX_QUESTIONS } from "./questions";

const byPerson = (source: unknown) => {
  const s = source as { type?: string; editedBy?: string } | null;
  return s?.type !== "regulation" || !!s.editedBy;
};

export async function deriveRegulationFacts(regulationId: string, by: string) {
  await assertReady();
  const ctx = await loadContext(regulationId);

  // scope and definition articles: by title in the opening chapter, else the first three articles
  const articles = ctx.nodes.filter((n) => n.kind === "article");
  let scopeArticles = articles.slice(0, 6).filter((a) => /scope|subject matter|definition/i.test(a.title));
  if (!scopeArticles.length) scopeArticles = articles.slice(0, 3);

  // what a person wrote or corrected stays; what the model derived last time is replaced
  const kept = ctx.regulationFacts.filter((f) => byPerson(f.source));
  const derived = ctx.regulationFacts.filter((f) => !byPerson(f.source));

  const result = await runTask(regulationFacts, {
    regulation: ctx.regulationIn, company: ctx.companyName,
    articles: scopeArticles.map(ctx.toArticleIn),
    units: ctx.units.map((u) => ({ name: u.name, kind: u.kind })),
    facts: ctx.generalFacts.map(ctx.toFactIn),
    keptFacts: kept.map(ctx.toFactIn),
  });

  const known = new Set(ctx.generalFacts.map((f) => f.id));
  const wanted = result.facts.map((f) => ({ ...f, statement: f.statement.trim() }))
    .filter((f, i, all) => all.findIndex((x) => x.statement === f.statement) === i)
    .filter((f) => !kept.some((k) => k.statement === f.statement));
  // a statement that comes out the same keeps its row and its id, so verdicts citing it stay valid
  const gone = derived.filter((d) => !wanted.some((w) => w.statement === d.statement));
  const fresh = wanted.filter((w) => !derived.some((d) => d.statement === w.statement));
  if (gone.length) await prisma.fact.deleteMany({ where: { id: { in: gone.map((f) => f.id) } } });
  for (const f of fresh) {
    await createFact({
      unitId: null, regulationId, statement: f.statement, status: "confirmed",
      source: { type: "regulation", ref: f.articleRef, basedOn: f.basedOnFactIds.filter((id) => known.has(id)) },
    });
  }

  const p = getProvider();
  const data = { openQuestions: cleanQuestions(result.openQuestions, { max: MAX_QUESTIONS.scope, vocabulary: answeredTopics(ctx.facts) }) as any, provider: p.name, model: modelLabel(["regulation_facts"]), createdBy: by, createdAt: new Date() };
  await prisma.scopeCheck.upsert({ where: { regulationId }, create: { regulationId, ...data }, update: data });
  // every article verdict rests on these facts
  if (gone.length || fresh.length) await prisma.nodeVerdict.updateMany({ where: { regulationId }, data: { stale: true } });
  return getScope(regulationId);
}

export async function getScope(regulationId: string) {
  const check = await prisma.scopeCheck.findUnique({ where: { regulationId } });
  if (!check) return null;
  const [facts, general] = await Promise.all([
    prisma.fact.findMany({ where: { regulationId, status: "confirmed" }, orderBy: { id: "asc" } }),
    prisma.fact.findMany({ where: { regulationId: null, status: "confirmed" }, select: { id: true, statement: true, source: true, updatedAt: true } }),
  ]);
  const since = (f: { updatedAt: Date }) => f.updatedAt > check.createdAt;
  const statements = new Map(general.map((f) => [f.id, factText(f)]));
  return {
    regulationId, provider: check.provider, model: check.model, createdBy: check.createdBy, createdAt: check.createdAt,
    facts: facts.map((f) => {
      const src = f.source as { type?: string; ref?: string; basedOn?: string[]; editedBy?: string } | null;
      return {
        id: f.id, statement: f.statement, articleRef: src?.type === "regulation" ? src.ref ?? "" : "",
        by: src?.editedBy ?? (src?.type === "regulation" ? null : src?.ref ?? "a person"),
        basedOn: (src?.basedOn ?? []).filter((id) => statements.has(id)).map((id) => ({ id, statement: statements.get(id)! })),
      };
    }),
    // Company facts were added or changed since, or a person wrote or corrected one of the statements:
    // the next article run reads the scope and definition articles again first (services/run.ts).
    outdated: general.some(since) || facts.some((f) => byPerson(f.source) && since(f)),
  };
}
