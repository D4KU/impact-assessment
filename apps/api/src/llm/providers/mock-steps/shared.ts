/**
 * Helpers that several steps of the mock share: how the company's roles are read from the regulation facts,
 * which roles an article addresses, and which topics it is about. None of this is used with a real model.
 */
import type { ArticleIn, FactIn } from "../../types";
import { PUBLIC_BODY_TERMS, TOPICS, UMBRELLA_TERMS, countAll, roleRegex, roleTerms } from "../mock-knowledge";

export const an = (term: string) => (/^[aeiou]/i.test(term) ? `an ${term}` : `a ${term}`);
export const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

// The mock reads the statements of S1 back through their tags (see tagFact). A model reads the sentences.

export type MockRole = {
  name: string; state: "held" | "not_held" | "unknown";
  /** held through the company as an organisation, through business units, or both */
  viaGroup: boolean; viaUnits: boolean;
  /** the regulation facts that settle the role */
  facts: FactIn[];
};

export function rolesFrom(regulationTitle: string, regulationFacts: FactIn[]): MockRole[] {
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
export function viaUnit(role: MockRole, unit: { name: string; kind: string }): boolean {
  if (role.state !== "held") return false;
  if (unit.kind === "group") return role.viaGroup;
  return role.facts.some((f) => !/\bthrough\b|at (company|group) level/i.test(f.statement) || (/\bthrough\b/i.test(f.statement) && f.statement.includes(unit.name)));
}

export function analyse(text: string, roles: MockRole[]) {
  const company = roles
    .map((r) => ({ role: r, n: (text.match(roleRegex(r.name)) ?? []).length }))
    .filter((h) => h.n > 0).sort((a, b) => b.n - a.n);
  const companyHits = company.reduce((s, h) => s + h.n, 0);
  const publicHits = PUBLIC_BODY_TERMS.reduce((s, re) => s + (text.match(re) ?? []).length, 0);
  return { company, companyHits, publicHits };
}

export function topicHits(title: string, text: string) {
  return TOPICS.map((t) => ({
    topic: t,
    n: t.article.reduce((s, p) => s + countAll(text, p) + 3 * countAll(title, p), 0),
  })).filter((h) => h.n > 0).sort((a, b) => b.n - a.n);
}

export const isMaker = (r: MockRole) => /^(provider|manufacturer)$/.test(r.name);

/** The company roles an article addresses, read from its title and wording. Shared by S2 and S3. */
export function addressedRoles(article: ArticleIn, roles: MockRole[], nature: string): MockRole[] {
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
