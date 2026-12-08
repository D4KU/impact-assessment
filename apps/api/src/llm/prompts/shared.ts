import type { ArticleIn, FactIn, KnownQuestion } from "../types";

/** Rules every step shares. Kept in one place so a change applies to all prompts. */
export const GROUND_RULES = `Ground rules
- Work only from the material in this message. Do not use outside knowledge about the company.
- A company fact may only be cited by its ID, and only if it appears in the list given to you.
- If the material does not settle a question, say so: use the "needs_info" state and ask one precise question. Never assume a fact.
- Give reasons a regulatory affairs lead can check in ten seconds: short, concrete, no hedging phrases.
- Answer with one JSON object that matches the schema. No text before or after it.`;

/**
 * When to ask, and how to word it, in the steps that can return open questions. These rules refine the ground rule on
 * "needs_info": a real model asks far more questions than it has to unless told what a question is for, and it words
 * the same question differently on every article unless it is shown the wording already in use (see questionKey()).
 * `known` is false for a step that is not given <known_questions>.
 */
export function questionRules(o: { known: boolean; step: "company" | "unit" | "branch" }): string {
  // the same limits services/questions.ts enforces, whatever the model returns
  const limit = o.step === "company" ? "Ask at most one question." : o.step === "unit" ? "Ask at most one question per unit." : "Ask at most two questions in all.";
  return `Questions
These rules come before the ground rule on "needs_info".
- Ask only when the answer would change your verdict. If every possible answer leads to the same verdict, decide, and set confidence to "low" when you are unsure. A question belongs with a "needs_info" verdict only.
- Ask for a standing fact about the company or about one unit (for example a device class, or whether the unit does something), never about this article. A question must make sense to someone who has not read the article and must be answerable with a statement. Prefer a question that can be answered with yes or no.
- ${limit}${o.known ? `
- If a question in <known_questions> asks for the same fact, copy its wording and its topic exactly. Never ask for what a fact in <facts> already answers.` : ""}
- topic: a short lowercase slug naming the fact asked for, such as "device-class" or "imports-products". Questions about the same fact always share one topic, whatever their wording.`;
}

/** Questions that are open now, as "topic | question" lines. Empty when there are none, so the prompt carries no empty block. */
export function knownQuestionsBlock(qs: KnownQuestion[] | undefined): string {
  if (!qs?.length) return "";
  return `<known_questions>\n${qs.map((q) => `${q.topic} | ${q.question}`).join("\n")}\n</known_questions>\n\n`;
}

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
