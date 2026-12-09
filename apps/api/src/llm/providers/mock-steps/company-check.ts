/** S2: company check per article. Does the article put a duty on a role the company holds? */
import type { CompanyCheckResult } from "@hlia/shared";
import type { CompanyCheckIn } from "../../types";
import { roleRegex } from "../mock-knowledge";
import { an, addressedRoles, analyse, isMaker, rolesFrom, topicHits, type MockRole } from "./shared";

/** "<company role> shall": the wording by which an article puts a duty on a company. */
const DUTY = /\b(providers?|deployers?|importers?|distributors?|operators?|manufacturers?|authorised representatives?)(\s+of\s+[^,.;]{0,80})?\s+shall\b/gi;
/** Titles and section headings that are about public bodies. */
const PUBLIC_SUBJECT = /notifying authorit|notified bod|conformity assessment bodies|\bai office\b|\bboard\b|advisory forum|scientific panel|competent authorit|market surveillance|union safeguard|mutual assistance|testing support|\bcommission\b|member states|pool of experts|powers? (of|to)|data protection supervisor|union institutions/i;

type Decision = Omit<CompanyCheckResult, "quotes">;

export function companyCheck(i: CompanyCheckIn): CompanyCheckResult {
  const d = decide(i);
  return { ...d, quotes: quotesFor(i, d) };
}

/**
 * The passages a reader would point at: sentences that put a duty on a company role, or that name the addressee.
 * Copied from the article as they stand, so the UI can find them again.
 */
function quotesFor(i: CompanyCheckIn, d: Decision): string[] {
  const sentences = i.article.text.split(/(?<=[.;:])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length > 20);
  const terms = d.addressee.split(/,\s*|\s+and\s+/).map((t) => t.trim().replace(/s$/, "")).filter((t) => t.length > 3);
  const named = (s: string) => terms.some((t) => roleRegex(t).test(s));
  const duty = (s: string) => new RegExp(DUTY.source, "i").test(s);
  const picked = d.nature === "scope_or_definition" || d.nature === "final_provision"
    ? sentences.slice(0, 1)
    : [...sentences.filter((s) => duty(s) && named(s)), ...sentences.filter((s) => duty(s) || named(s))];
  return [...new Set(picked)].slice(0, 3).map((s) => (s.length > 300 ? s.slice(0, 300) : s));
}

function decide(i: CompanyCheckIn): Decision {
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
        openQuestions: [{ question: `Does ${company} develop general-purpose AI models or place them on the market?`, topic: "develops-gpai", askFunction: "Responsible AI Office" }] };
  }

  let nature: Decision["nature"];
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
  const none: Decision = {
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
    const landsIn: Decision["landsIn"] = [];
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
