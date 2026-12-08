/** S1: how the company falls under the regulation, stated as facts, from the tags of the company facts. */
import type { OpenQuestion, RegulationFacts } from "@hlia/shared";
import type { FactIn, RegulationFactsIn } from "../../types";
import { UMBRELLA_TERMS, roleRegex, roleTerms } from "../mock-knowledge";
import { an, list } from "./shared";

type TagIndex = Map<string, Map<string, string[]>>; // unitId ("group" for company level) -> tag -> fact ids

function indexFacts(facts: FactIn[]): TagIndex {
  const idx: TagIndex = new Map();
  for (const f of facts) {
    const unit = f.unitId ?? "group";
    if (!idx.has(unit)) idx.set(unit, new Map());
    for (const t of f.tags) {
      const m = idx.get(unit)!;
      m.set(t, [...(m.get(t) ?? []), f.id]);
    }
  }
  return idx;
}

export function regulationFacts(i: RegulationFactsIn): RegulationFacts {
  const defArticle = i.articles.find((a) => /definition/i.test(a.title)) ?? i.articles[i.articles.length - 1];
  const scopeArticle = i.articles.find((a) => /scope/i.test(a.title)) ?? i.articles[0];
  const isAiReg = /artificial intelligence/i.test(i.regulation.title);
  const idx = indexFacts(i.facts);
  const unitName = new Map(i.facts.filter((f) => f.unitId).map((f) => [f.unitId!, f.unitName]));
  const unitsWith = (...tags: string[]) => [...idx.entries()].filter(([u, m]) => u !== "group" && tags.every((t) => m.has(t))).map(([u]) => u);
  const factIds = (units: string[], ...tags: string[]) => [...new Set(units.flatMap((u) => tags.flatMap((t) => idx.get(u)?.get(t) ?? [])))];
  const anyFact = (tag: string) => [...idx.values()].flatMap((m) => m.get(tag) ?? []);
  const lead = `Under the ${i.regulation.shortTitle}, ${i.company}`;
  const products = isAiReg ? "products with AI functions" : "products";

  const facts: RegulationFacts["facts"] = [];
  const openQuestions: OpenQuestion[] = [];
  // what a person has settled is left alone
  const settled = new Set(i.keptFacts.flatMap((f) => f.tags));
  const open = (term: string) => !settled.has(`role:${term}`) && !settled.has(`not-role:${term}`);

  // scope
  const market = [...anyFact("eu-established"), ...anyFact("places-on-eu-market")];
  const subject = isAiReg ? [...anyFact("ai-in-product"), ...anyFact("uses-ai-internally")] : [...anyFact("device-class"), ...anyFact("manufacturer")];
  if (!settled.has("in-scope") && !settled.has("not:in-scope")) {
    if (market.length && subject.length) {
      facts.push({
        statement: `${lead} is in scope: it is established in the Union, and its units place ${products} on the EU market${isAiReg && anyFact("uses-ai-internally").length ? " and use AI systems themselves" : ""}.`,
        articleRef: scopeArticle?.label ?? "", basedOnFactIds: [...market.slice(0, 3), ...subject.slice(0, 3)],
      });
    } else {
      openQuestions.push({ question: `Does ${i.company} place ${isAiReg ? "AI systems or products with AI functions" : "products covered by this regulation"} on the EU market, or use them in the EU?`, topic: "eu-market-activity", askFunction: "Regulatory Affairs" });
    }
  }

  // the categories the regulation defines; umbrella terms follow from the others and need no fact of their own
  const defined = roleTerms(i.regulation.title).filter((t) => !UMBRELLA_TERMS.includes(t) && t !== "downstream provider" && roleRegex(t).test(defArticle?.text ?? ""));
  const ref = defArticle?.label ?? "";
  for (const term of defined.filter(open)) {
    if (/provider|manufacturer/.test(term)) {
      const via = isAiReg && term === "provider" ? unitsWith("ai-in-product", "places-on-eu-market") : unitsWith("places-on-eu-market");
      if (via.length) {
        facts.push({
          statement: `${lead} is ${an(term)} through ${list(via.map((u) => unitName.get(u) ?? u))}: ${via.length > 1 ? "these units place" : "this unit places"} ${products} on the EU market under the company's name.`,
          articleRef: ref, basedOnFactIds: factIds(via, "places-on-eu-market", ...(isAiReg ? ["ai-in-product"] : [])),
        });
      } else {
        openQuestions.push({ question: `Which units place ${isAiReg ? "products with AI functions" : "products covered by this regulation"} on the EU market under the company's name?`, topic: "places-on-market", askFunction: "Regulatory Affairs" });
      }
    } else if (term === "deployer") {
      const ids = anyFact("uses-ai-internally");
      if (ids.length) facts.push({ statement: `${lead} is a deployer at company level: it uses AI systems internally under its own authority.`, articleRef: ref, basedOnFactIds: ids });
      else openQuestions.push({ question: "Does the company use AI systems internally, and in which processes?", topic: "uses-ai-internally", askFunction: "IT" });
    } else if (term === "importer" || term === "distributor") {
      const verb = term === "importer" ? "imports" : "distributes";
      const yes = anyFact(verb), no = anyFact(`not:${verb}`);
      if (yes.length) facts.push({ statement: `${lead} is ${an(term)} at company level: a company fact states that it ${verb} third-party products.`, articleRef: ref, basedOnFactIds: yes });
      else if (no.length) facts.push({ statement: `${lead} is not ${an(term)}: a company fact states that it does not ${verb.replace(/s$/, "")} third-party products.`, articleRef: ref, basedOnFactIds: no });
      else {
        openQuestions.push({
          question: term === "importer"
            ? "Does any unit place on the EU market products that carry the name of a company established outside the EU (acting as importer)?"
            : "Does any unit make third-party products available on the EU market without being their manufacturer or importer (acting as distributor)?",
          topic: term === "importer" ? "acts-as-importer" : "acts-as-distributor",
          askFunction: "Regulatory Affairs",
        });
      }
    } else if (term === "authorised representative") {
      const rep = anyFact("authorised-rep"), eu = anyFact("eu-established");
      if (rep.length) facts.push({ statement: `${lead} is an authorised representative at company level: a company fact states that it acts on a mandate from another company.`, articleRef: ref, basedOnFactIds: rep });
      else if (eu.length) facts.push({ statement: `${lead} is not an authorised representative: it is established in the Union and acts under its own name, not on a mandate from another company.`, articleRef: ref, basedOnFactIds: eu });
    }
  }
  return { facts, openQuestions };
}
