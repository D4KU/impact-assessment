import type { ArticleIn, FactIn } from "../types";

/** Rules every step shares. Kept in one place so a change applies to all prompts. */
export const GROUND_RULES = `Ground rules
- Work only from the material in this message. Do not use outside knowledge about the company.
- A company fact may only be cited by its ID, and only if it appears in the list given to you.
- If the material does not settle a question, say so: use the "needs_info" state and ask one precise question. Never assume a fact.
- Give reasons a regulatory affairs lead can check in ten seconds: short, concrete, no hedging phrases.
- Answer with one JSON object that matches the schema. No text before or after it.`;

const MAX_ARTICLE_CHARS = 14000;

export function articleBlock(a: ArticleIn): string {
  const text = a.text.length > MAX_ARTICLE_CHARS
    ? a.text.slice(0, MAX_ARTICLE_CHARS) + "\n[text shortened]"
    : a.text;
  return `<article id="${a.id}">
${a.path ? a.path + "\n" : ""}${a.label}${a.title ? " — " + a.title : ""}

${text}
</article>`;
}

export function factsBlock(facts: FactIn[]): string {
  if (!facts.length) return "<facts>\n(none)\n</facts>";
  return `<facts>
${facts.map((f) => `${f.id} [${f.unitName}] ${f.statement}`).join("\n")}
</facts>`;
}

/** Facts that say how the company falls under the regulation being checked. Listed apart from the general facts so they are read first. */
export function regulationFactsBlock(facts: FactIn[]): string {
  if (!facts.length) return "<regulation_facts>\n(none)\n</regulation_facts>";
  return `<regulation_facts>
${facts.map((f) => `${f.id} ${f.statement}`).join("\n")}
</regulation_facts>`;
}
