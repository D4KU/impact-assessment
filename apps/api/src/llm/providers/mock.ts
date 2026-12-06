/**
 * Mock provider.
 *
 * Returns schema-valid output for every AI step without a model, from keyword heuristics over the same
 * structured input a real prompt is built from. It exists so the whole system can be built, clicked through
 * and demonstrated before a model is chosen. Its verdicts are plausible, not correct: they are not an assessment.
 *
 * Replace it by setting LLM_PROVIDER to a real provider. Nothing outside this folder knows the mock exists.
 */
import type {
  BranchCheckResult, CompanyCheckResult, HandoffScope, NotificationDraft, OpenQuestion,
  OrgExtraction, RegulationFacts, UnitCheckResult,
} from "@hlia/shared";
import { env } from "../../env";
import type {
  ArticleIn, BranchCheckIn, CompanyCheckIn, FactIn, HandoffScopeIn, LlmProvider, NotificationIn,
  OrgExtractionIn, ProviderRequest, RegulationFactsIn, UnitCheckIn,
} from "../types";
import { PUBLIC_BODY_TERMS, TOPICS, UMBRELLA_TERMS, countAll, roleRegex, roleTerms } from "./mock-knowledge";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function mockProvider(): LlmProvider {
  return {
    name: "mock",
    model: "mock-heuristics-v1",
    // the mock is one set of heuristics: a model setting per step has nothing to choose between
    modelFor: () => "mock-heuristics-v1",
    async generate(req: ProviderRequest): Promise<unknown> {
      if (env.mockLatencyMs > 0) await sleep(env.mockLatencyMs);
      switch (req.task) {
        case "org_extraction": return orgExtraction(req.input as OrgExtractionIn);
        case "regulation_facts": return regulationFacts(req.input as RegulationFactsIn);
        case "company_check": return companyCheck(req.input as CompanyCheckIn);
        case "unit_check": return unitCheck(req.input as UnitCheckIn);
        case "branch_check": return branchCheck(req.input as BranchCheckIn);
        case "handoff_scope": return handoffScope(req.input as HandoffScopeIn);
        case "notification": return notification(req.input as NotificationIn);
      }
    },
  };
}

// ------------------------------------------------------------ S0: parse the demo documents' markdown

function orgExtraction(i: OrgExtractionIn): OrgExtraction {
  const out: OrgExtraction = { productLines: [], functions: [], processes: [], sops: [], facts: [] };
  const known = new Map(i.knownUnits.map((u) => [u.toLowerCase(), u]));
  const unitOf = (name: string) => known.get(name.trim().toLowerCase()) ?? null;
  const lines = i.text.split(/\r?\n/);
  let factsUnit: string | null | undefined; // undefined = not inside a facts section

  for (let n = 0; n < lines.length; n++) {
    const line = lines[n].trim();
    const heading = line.match(/^#{1,4}\s+(.*)$/);
    if (heading) {
      const m = heading[1].match(/^facts:\s*(.+)$/i);
      if (!m) factsUnit = undefined;
      else if (/^company$/i.test(m[1].trim())) factsUnit = null;
      else factsUnit = unitOf(m[1]) ?? undefined;
      continue;
    }
    if (factsUnit !== undefined && /^[-*]\s+/.test(line)) {
      const statement = line.replace(/^[-*]\s+/, "");
      out.facts.push({ unit: factsUnit, statement, quote: statement.slice(0, 200) });
      continue;
    }
    if (line.startsWith("|") && lines[n + 1]?.trim().match(/^\|[\s:|-]+\|$/)) {
      const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const header = cells(line).map((h) => h.toLowerCase());
      const col = (name: string) => header.indexOf(name);
      let r = n + 2;
      for (; r < lines.length && lines[r].trim().startsWith("|"); r++) {
        const c = cells(lines[r]);
        const quote = lines[r].trim().slice(0, 200);
        const get = (name: string) => (col(name) >= 0 ? c[col(name)] ?? "" : "");
        if (col("sop code") >= 0) {
          out.sops.push({ code: get("sop code"), title: get("title"), processCode: get("process code"), quote });
        } else if (col("process code") >= 0) {
          out.processes.push({ code: get("process code"), name: get("process"), group: get("group"), ownerFunction: get("owner function"), description: get("description"), quote });
        } else if (col("product line") >= 0) {
          const unit = unitOf(get("business unit"));
          if (unit) out.productLines.push({ unit, name: get("product line"), description: get("description"), quote });
        } else if (col("function") >= 0) {
          const unit = unitOf(get("business unit"));
          if (unit) out.functions.push({ unit, name: get("function"), owner: get("owner"), quote });
        }
      }
      n = r - 1;
    }
  }
  return out;
}

// ------------------------------------------------------------ S1: how the company falls under the regulation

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

const an = (term: string) => (/^[aeiou]/i.test(term) ? `an ${term}` : `a ${term}`);
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

function regulationFacts(i: RegulationFactsIn): RegulationFacts {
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
      openQuestions.push({ question: `Does ${i.company} place ${isAiReg ? "AI systems or products with AI functions" : "products covered by this regulation"} on the EU market, or use them in the EU?`, askFunction: "Regulatory Affairs" });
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
        openQuestions.push({ question: `Which units place ${isAiReg ? "products with AI functions" : "products covered by this regulation"} on the EU market under the company's name?`, askFunction: "Regulatory Affairs" });
      }
    } else if (term === "deployer") {
      const ids = anyFact("uses-ai-internally");
      if (ids.length) facts.push({ statement: `${lead} is a deployer at company level: it uses AI systems internally under its own authority.`, articleRef: ref, basedOnFactIds: ids });
      else openQuestions.push({ question: "Does the company use AI systems internally, and in which processes?", askFunction: "IT" });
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

// The mock reads the statements above back through their tags (see tagFact). A model reads the sentences.

type MockRole = {
  name: string; state: "held" | "not_held" | "unknown";
  /** held through the company as an organisation, through business units, or both */
  viaGroup: boolean; viaUnits: boolean;
  /** the regulation facts that settle the role */
  facts: FactIn[];
};

function rolesFrom(regulationTitle: string, regulationFacts: FactIn[]): MockRole[] {
  const terms = roleTerms(regulationTitle);
  const base = (name: string): MockRole => {
    const yes = regulationFacts.filter((f) => f.tags.includes(`role:${name}`));
    const no = regulationFacts.filter((f) => f.tags.includes(`not-role:${name}`));
    if (yes.length) {
      // "at company level" and "through <units>" say where the role sits; a statement with neither holds everywhere
      const group = yes.some((f) => /at (company|group) level/i.test(f.statement)), units = yes.some((f) => /\bthrough\b/i.test(f.statement));
      return { name, state: "held", viaGroup: group || !units, viaUnits: units || !group, facts: yes };
    }
    return { name, state: no.length ? "not_held" : "unknown", viaGroup: false, viaUnits: false, facts: no };
  };
  const plain = terms.filter((t) => !UMBRELLA_TERMS.includes(t) && t !== "downstream provider").map(base);
  const out = [...plain];
  for (const t of terms) {
    if (t === "downstream provider") {
      const own = base(t), provider = plain.find((r) => r.name === "provider");
      out.push(own.state === "unknown" && provider ? { ...provider, name: t } : own);
    } else if (UMBRELLA_TERMS.includes(t)) {
      const own = base(t), held = plain.filter((r) => r.state === "held");
      out.push(own.state !== "unknown" ? own : held.length
        ? { name: t, state: "held", viaGroup: held.some((r) => r.viaGroup), viaUnits: held.some((r) => r.viaUnits), facts: held.flatMap((r) => r.facts) }
        : { name: t, state: plain.some((r) => r.state === "unknown") ? "unknown" : "not_held", viaGroup: false, viaUnits: false, facts: [] });
    }
  }
  return out;
}

/** Does the company hold the role through this unit? */
function viaUnit(role: MockRole, unit: { name: string; kind: string }): boolean {
  if (role.state !== "held") return false;
  if (unit.kind === "group") return role.viaGroup;
  return role.facts.some((f) => !/\bthrough\b|at (company|group) level/i.test(f.statement) || (/\bthrough\b/i.test(f.statement) && f.statement.includes(unit.name)));
}

// ------------------------------------------------------------ S2: company check per article

function analyse(text: string, roles: MockRole[]) {
  const company = roles
    .map((r) => ({ role: r, n: (text.match(roleRegex(r.name)) ?? []).length }))
    .filter((h) => h.n > 0).sort((a, b) => b.n - a.n);
  const companyHits = company.reduce((s, h) => s + h.n, 0);
  const publicHits = PUBLIC_BODY_TERMS.reduce((s, re) => s + (text.match(re) ?? []).length, 0);
  return { company, companyHits, publicHits };
}

function topicHits(title: string, text: string) {
  return TOPICS.map((t) => ({
    topic: t,
    n: t.article.reduce((s, p) => s + countAll(text, p) + 3 * countAll(title, p), 0),
  })).filter((h) => h.n > 0).sort((a, b) => b.n - a.n);
}

/** "<company role> shall": the wording by which an article puts a duty on a company. */
const DUTY = /\b(providers?|deployers?|importers?|distributors?|operators?|manufacturers?|authorised representatives?)(\s+of\s+[^,.;]{0,80})?\s+shall\b/gi;
/** Titles and section headings that are about public bodies. */
const PUBLIC_SUBJECT = /notifying authorit|notified bod|conformity assessment bodies|\bai office\b|\bboard\b|advisory forum|scientific panel|competent authorit|market surveillance|union safeguard|mutual assistance|testing support|\bcommission\b|member states|pool of experts|powers? (of|to)|data protection supervisor|union institutions/i;

const isMaker = (r: MockRole) => /^(provider|manufacturer)$/.test(r.name);

/** The company roles an article addresses, read from its title and wording. Shared by S2 and S3. */
function addressedRoles(article: ArticleIn, roles: MockRole[], nature: string): MockRole[] {
  const a = analyse(`${article.title}\n${article.text}`, roles);
  // a role in the title is the addressee, unless the title names it as the recipient ("information to deployers")
  const titleRoles = roles.filter((r) => roleRegex(r.name).test(article.title) && !new RegExp(`\\bto\\s+(the\\s+)?${r.name}`, "i").test(article.title));
  // an authorised representative "of providers" is the representative
  const rep = titleRoles.find((r) => r.name === "authorised representative");
  let addressed = rep ? [rep] : titleRoles.length ? titleRoles : a.company.filter((h) => h.n >= Math.max(1, a.company[0]?.n * 0.35)).map((h) => h.role);
  const primary = roles.find((r) => isMaker(r) && r.state === "held") ?? roles.find(isMaker);
  if (nature === "obligation" && !addressed.length && primary) addressed = [primary];
  return addressed;
}

function companyCheck(i: CompanyCheckIn): CompanyCheckResult {
  const { article, company } = i;
  const roles = rolesFrom(i.regulation.title, i.regulationFacts);
  const text = `${article.title}\n${article.text}`;
  const a = analyse(text, roles);
  const title = article.title.toLowerCase();
  const section = (article.path.split("›").pop() ?? "").toLowerCase();
  const duty = (article.text.match(DUTY) ?? []).length;
  const titleRoles = roles.filter((r) => roleRegex(r.name).test(article.title) && !new RegExp(`\\bto\\s+(the\\s+)?${r.name}`, "i").test(article.title));
  const productRule = /shall be (designed|developed|accompanied|drawn up|established|tested|kept)|shall (comply with|undergo|bear)|\bAI systems? shall\b/i.test(text);
  const publicFocus = (PUBLIC_SUBJECT.test(title) || PUBLIC_SUBJECT.test(section)) && !/^(cooperation|obligations? of)/.test(title) && !titleRoles.length;
  const ids = (rs: MockRole[]) => [...new Set(rs.flatMap((r) => r.facts.map((f) => f.id)))];

  const outOfScope = i.regulationFacts.filter((f) => f.tags.includes("not:in-scope"));
  if (outOfScope.length) {
    return { addressee: "", nature: "obligation", state: "does_not_apply", confidence: "high", landsIn: [], openQuestions: [],
      citedFactIds: outOfScope.map((f) => f.id), reason: `${company} is not in scope of this regulation, so none of its articles applies.` };
  }

  // provisions about general-purpose AI models have their own addressee
  const gpai = (/general-purpose ai models?/.test(title) && !/ai systems/.test(title)) || /general-purpose ai models?/i.test(article.path);
  if (gpai) {
    const no = i.facts.filter((f) => f.tags.includes("not:gpai-provider"));
    const base = { addressee: "providers of general-purpose AI models", nature: "obligation" as const, landsIn: [] };
    return no.length
      ? { ...base, state: "does_not_apply", confidence: "high", citedFactIds: no.map((f) => f.id), openQuestions: [],
        reason: `Addressed to providers of general-purpose AI models. ${company} does not develop such models.` }
      : { ...base, state: "needs_info", confidence: "low", citedFactIds: [],
        reason: `Addressed to providers of general-purpose AI models. No company fact says whether ${company} develops such models.`,
        openQuestions: [{ question: `Does ${company} develop general-purpose AI models or place them on the market?`, askFunction: "Responsible AI Office" }] };
  }

  let nature: CompanyCheckResult["nature"];
  if (/^(subject matter|scope|definitions?)\b|subject matter and scope/.test(title)) nature = "scope_or_definition";
  else if (/entry into force|amendments? to|^repeal|exercise of the delegation|committee procedure|evaluation and review/.test(title)) nature = "final_provision";
  else if (publicFocus && duty < 2) nature = "procedure_of_others";
  else if (a.companyHits === 0 && !productRule) nature = "procedure_of_others";
  else if (a.publicHits >= 4 * a.companyHits && a.companyHits <= 2 && !productRule) nature = "procedure_of_others";
  else nature = "obligation";

  // a list in an annex that names the legislation the company's products fall under is context, not a procedure
  const heldMaker = roles.find((r) => isMaker(r) && r.state === "held");
  if (/^annex/i.test(article.label) && nature === "procedure_of_others" && /^list of/.test(title) && /medical devices?/i.test(article.text) && heldMaker) {
    return { addressee: "", nature: "scope_or_definition", state: "applies", confidence: "medium", landsIn: ["business_units"], openQuestions: [],
      citedFactIds: ids([heldMaker]),
      reason: `Lists the product legislation that makes an AI system high-risk when it is part of a regulated product. The list includes medical devices, which is what ${company} places on the market. It applies as context for the classification.` };
  }

  const addressed = addressedRoles(article, roles, nature);
  const held = addressed.filter((r) => r.state === "held");
  const unknown = addressed.filter((r) => r.state === "unknown");
  const names = (rs: MockRole[]) => rs.map((r) => `${r.name}s`).join(", ");
  const groupTopics = topicHits(article.title, article.text).filter((h) => h.topic.group);
  const none: CompanyCheckResult = {
    addressee: names(addressed), nature, state: "does_not_apply", reason: "", citedFactIds: [],
    confidence: "medium", landsIn: [], openQuestions: [],
  };
  const inScope = i.regulationFacts.filter((f) => f.tags.includes("in-scope"));

  if (nature === "scope_or_definition") {
    return { ...none, addressee: "", state: "applies", confidence: "high", landsIn: ["business_units"], citedFactIds: inScope.map((f) => f.id),
      reason: `Sets the scope or the terms every other article uses. ${company} is in scope of this regulation, so it applies as context; it creates no process duty of its own.` };
  }
  if (nature === "final_provision") {
    return { ...none, addressee: "the legislator", confidence: "high",
      reason: "Final provision about the legal act itself. It creates no duty for a company." };
  }
  if (nature === "procedure_of_others") {
    return { ...none, addressee: "public bodies",
      confidence: a.companyHits === 0 ? "high" : "low",
      reason: a.companyHits === 0
        ? `Addressed to public bodies only. It creates no duty for ${company}.`
        : `Mainly organises the work of public bodies; ${names(addressed)} are mentioned in passing. No duty for ${company} was recognised.` };
  }
  if (held.length) {
    const landsIn: CompanyCheckResult["landsIn"] = [];
    if (held.some((r) => r.viaUnits)) landsIn.push("business_units");
    if (held.some((r) => r.viaGroup) || groupTopics.length) landsIn.push("group_functions");
    const where = (r: MockRole) => {
      const through = r.facts.map((f) => f.statement.match(/\bthrough ([^:.]+)/i)?.[1]).find(Boolean);
      return through ? ` through ${through}` : r.viaGroup && !r.viaUnits ? " at company level" : "";
    };
    return { ...none, state: "applies", landsIn,
      confidence: a.publicHits > 2 * a.companyHits ? "low" : a.company[0]?.n >= 3 || !a.company.length ? "high" : "medium",
      citedFactIds: ids(held).slice(0, 5),
      reason: `Addressed to ${names(addressed)}. ${company} is ${held.map((r) => `${an(r.name)}${where(r)}`).join("; ")}.` };
  }
  if (unknown.length) {
    return { ...none, state: "needs_info", confidence: "low",
      reason: `Addressed to ${names(addressed)}. No fact says whether ${company} is ${unknown.map((r) => an(r.name)).join(" or ")}; the open question about it settles this.`,
      openQuestions: [] };
  }
  return { ...none, confidence: a.company[0]?.n >= 2 ? "high" : "medium", citedFactIds: ids(addressed).slice(0, 5),
    reason: `Addressed to ${names(addressed) || "categories the company does not fall into"} only. ${company} is none of these.` };
}

// ------------------------------------------------------------ S3: business-unit check

function unitCheck(i: UnitCheckIn): UnitCheckResult {
  const text = `${i.article.title}\n${i.article.text}`;
  const mentionsAi = /\bAI systems?\b/.test(text);
  const highRisk = countAll(text, "high-risk") > 0;
  const gpai = countAll(text, "general-purpose AI model") >= 3;
  const groupTopics = topicHits(i.article.title, i.article.text).filter((h) => h.topic.group);
  const roles = rolesFrom(i.regulation.title, i.regulationFacts);
  // only an article that puts a duty on someone has addressees to compare the units with
  const addressed = i.nature === "obligation" ? addressedRoles(i.article, roles, i.nature) : [];
  const heldAddressed = addressed.filter((r) => r.state === "held");

  return {
    units: i.units.map((u) => {
      const withTag = (t: string) => u.facts.filter((f) => f.tags.includes(t));
      const base = { unitId: u.unitId, citedFactIds: [] as string[], confidence: "medium" as const, openQuestions: [] as OpenQuestion[] };

      // step 1: does the unit carry what brings the company under this article?
      if (u.kind !== "group") {
        if (i.nature === "obligation" && heldAddressed.length && !heldAddressed.some((r) => viaUnit(r, u))) {
          return { ...base, state: "does_not_apply" as const, confidence: "high" as const, citedFactIds: [...new Set(heldAddressed.flatMap((r) => r.facts.map((f) => f.id)))].slice(0, 3),
            reason: `The article addresses ${heldAddressed.map((r) => `${r.name}s`).join(", ")}. The company is not ${heldAddressed.map((r) => an(r.name)).join(" or ")} through this unit.` };
        }
        if (i.nature === "scope_or_definition" && !roles.some((r) => viaUnit(r, u))) {
          return { ...base, state: "does_not_apply" as const, reason: "No fact places this unit under the regulation." };
        }
      }

      if (u.kind === "group") {
        const deployer = addressed.some((r) => viaUnit(r, u));
        if (deployer) return { ...base, state: "applies" as const, citedFactIds: withTag("uses-ai-internally").map((f) => f.id), reason: "The duty attaches to the company's own use of such systems, which is organised at group level." };
        if (groupTopics.length) return { ...base, state: "applies" as const, reason: `Touches a company-level concern: ${groupTopics.slice(0, 2).map((h) => h.topic.label).join(", ")}.` };
        return { ...base, state: "does_not_apply" as const, reason: "The duty attaches to products, not to the company as an organisation." };
      }
      if (i.nature === "scope_or_definition") {
        return { ...base, state: "applies" as const, confidence: "high" as const, citedFactIds: withTag("places-on-eu-market").map((f) => f.id), reason: "Context for the unit's obligations under this regulation." };
      }
      const noAi = withTag("not:ai-in-product");
      if (mentionsAi && noAi.length) {
        return { ...base, state: "does_not_apply" as const, confidence: "high" as const, citedFactIds: noAi.map((f) => f.id), reason: "The unit's portfolio contains no AI function, so the article has nothing to attach to." };
      }
      if (gpai) {
        return { ...base, state: "does_not_apply" as const, reason: "The article concerns general-purpose AI models. The unit does not develop any." };
      }
      const cls = withTag("device-class");
      if (mentionsAi && highRisk && !cls.length) {
        const ra = "Regulatory Affairs";
        return { ...base, state: "needs_info" as const, confidence: "low" as const, citedFactIds: withTag("ai-in-product").map((f) => f.id),
          reason: "The article depends on whether the unit's AI software counts as high-risk. No fact states the device class or whether a notified body is involved.",
          openQuestions: [{ question: `Which MDR class does the AI-enabled software of ${u.name} have, and does its conformity assessment involve a notified body?`, askFunction: ra }] };
      }
      const cited = [...withTag("ai-in-product"), ...(highRisk ? cls : []), ...withTag("places-on-eu-market")].slice(0, 3).map((f) => f.id);
      return { ...base, state: "applies" as const, citedFactIds: cited,
        reason: mentionsAi
          ? `The unit places products with AI functions on the EU market${highRisk && cls.length ? ", and their device class brings a notified body into conformity assessment" : ""}.`
          : "The unit places products covered by this regulation on the EU market." };
    }),
  };
}

// ------------------------------------------------------------ S4: function and process check

function branchCheck(i: BranchCheckIn): BranchCheckResult {
  const hits = topicHits(i.article.title, i.article.text);
  const forced = new Set(i.forcedFunctionIds);
  const openQuestions: OpenQuestion[] = [];

  const scored = i.functions.map((f) => {
    const mine = hits.filter((h) => h.topic.functions.includes(f.key));
    return { f, mine, score: mine.reduce((s, h) => s + h.n, 0) };
  });
  const ranked = [...scored].sort((a, b) => b.score - a.score);
  const top = ranked[0]?.score ?? 0;
  const tracker = i.functions.find((f) => f.key === "ra") ?? i.functions.find((f) => f.key === "legal") ?? i.functions[0];
  const contextOnly = i.nature === "scope_or_definition" || top === 0;
  const responsibleIds = new Set<string>(
    contextOnly ? (tracker ? [tracker.functionId] : [])
      : ranked.filter((s) => s.score >= 2 || s.score === top).slice(0, 3).filter((s) => s.score > 0).map((s) => s.f.functionId));
  for (const id of forced) responsibleIds.add(id);
  const leadId = contextOnly ? tracker?.functionId : ranked[0]?.f.functionId;

  const functions: BranchCheckResult["functions"] = scored.map(({ f, mine }) => {
    if (!responsibleIds.has(f.functionId)) {
      return { functionId: f.functionId, state: "not_responsible" as const, lead: false, processes: [],
        confidence: mine.length ? "medium" as const : "high" as const,
        reason: "No requirement of this article falls to this function." };
    }
    const isLead = f.functionId === leadId;
    const words = contextOnly ? ["regulatory strategy", "new and changed regulations", "policy"] : mine.flatMap((h) => h.topic.process);
    const picked = f.processes
      .map((p) => ({ p, n: words.reduce((s, w) => s + countAll(`${p.name} ${p.description}`, w), 0) }))
      .filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 3);
    const topicNames = mine.slice(0, 2).map((h) => h.topic.label).join(" and ");
    if (!picked.length && (isLead || forced.has(f.functionId)) && !contextOnly) {
      // a gap in the process catalogue is reported in the reason; it is not a question a company fact could answer
      return { functionId: f.functionId, state: "responsible" as const, lead: isLead, processes: [], confidence: "low" as const,
        reason: `The article requires ${topicNames || "an activity"} from this function. No process in the catalogue covers it: a gap to raise with the function owner.` };
    }
    return {
      functionId: f.functionId, state: "responsible" as const, lead: isLead,
      // a scope article goes to whoever tracks regulations; a topic named several times is a clear hit; one mention is an inference
      confidence: contextOnly ? (i.nature === "scope_or_definition" ? "high" as const : "low" as const)
        : mine.reduce((s, h) => s + h.n, 0) >= 3 ? "high" as const : "medium" as const,
      reason: contextOnly
        ? (i.nature === "scope_or_definition" ? "Tracks the regulation and keeps its scope and terms available to the unit." : "No specific process topic was recognised; coordinates the assessment of this article.")
        : forced.has(f.functionId) && !mine.length ? "Set as responsible by a reviewer."
          : `The article sets requirements on ${topicNames}.`,
      processes: picked.map((x) => ({ processId: x.p.processId, reason: contextOnly ? "Where new regulatory requirements are taken in." : `Covers ${topicNames}.` })),
    };
  });
  return { functions, openQuestions };
}

// ------------------------------------------------------------ S5, S6: templates

function handoffScope(i: HandoffScopeIn): HandoffScope {
  const arts = i.articles.map((a) => a.label).join(", ");
  return {
    processScope: `Covers process ${i.process.id} ${i.process.name} as carried out in ${i.units.join(", ")} (${i.company}, ${i.scopeName}). ` +
      `The procedures of this process are checked against ${arts} of the ${i.regulation.shortTitle}, which the high-level impact assessment found to affect it. ` +
      `Other articles and other processes are out of scope of this project.`,
  };
}

function notification(i: NotificationIn): NotificationDraft {
  const lead = i.items.filter((x) => x.lead), contrib = i.items.filter((x) => !x.lead);
  const list = (xs: typeof i.items) => xs.map((x) => `  - ${x.label} ${x.title}${x.processes.length ? ` (${x.processes.join("; ")})` : ""}`).join("\n");
  return {
    subject: `${i.regulation.shortTitle}: articles that concern ${i.functionName}, ${i.unitName}`,
    body: [
      `${i.owner},`,
      `we have completed the high-level impact assessment of the ${i.regulation.shortTitle}. ${i.items.length} article${i.items.length === 1 ? "" : "s"} concern${i.items.length === 1 ? "s" : ""} ${i.functionName} in ${i.unitName}.`,
      lead.length ? `You lead on:\n${list(lead)}` : "",
      contrib.length ? `You contribute to:\n${list(contrib)}` : "",
      i.questions.length ? `Open questions for you:\n${i.questions.map((q) => `  - ${q}`).join("\n")}` : "",
      `Please open the assessment, confirm or decline responsibility for each article${i.questions.length ? ", and answer the questions. Where a question asks for a process, send its documentation" : ""}. A detailed assessment of your procedures follows for the articles you confirm.`,
      i.sender,
    ].filter(Boolean).join("\n\n"),
  };
}
