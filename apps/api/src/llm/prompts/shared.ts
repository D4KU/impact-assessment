import type { ArticleIn, CurrentRationale, FactIn } from "../types";

/** Rules every step shares. Kept in one place so a change applies to all prompts. */
export const GROUND_RULES = `Ground rules
- Work only from the material in this message. Do not use outside knowledge about the company.
- A company fact may only be cited by its ID, and only if it appears in the list given to you.
- If the material does not settle a question, say so: use the "needs_info" state and ask one precise question. Never assume a fact.
- Give reasons a regulatory affairs lead can check in ten seconds: short, concrete, no hedging phrases.
- Answer with one JSON object that matches the schema. No text before or after it.`;

/**
 * When to ask, and how to word it, in the steps that can return open questions. These rules refine the ground rule on
 * "needs_info": a real model asks far more questions than it has to unless told what a question is for.
 *
 * No step is shown the questions that are open now. They grow with every answer, so a prompt carrying them is never
 * the same twice — and a step whose prompt changes between otherwise identical asks can never be given a stored
 * answer instead of a model call (D55 reuse, docs/RECHECK-FINDINGS.md). The topic keeps the wording stable instead:
 * a model that words the same fact's question differently still gives the topic of what it asks for, and
 * services/questions.ts folds the two onto one question.
 */
export function questionRules(step: "company" | "unit"): string {
  // the same limits services/questions.ts enforces, whatever the model returns
  const limit = step === "company" ? "Ask at most one question." : "Ask at most one question per unit.";
  return `Questions
These rules come before the ground rule on "needs_info".
- Ask only when the answer would change your verdict. If every possible answer leads to the same verdict, decide, and set confidence to "low" when you are unsure. A question belongs with a "needs_info" verdict only.
- Ask for a standing fact about the company or about one unit (for example a device class, or whether the unit does something), never about this article. A question must make sense to someone who has not read the article and must be answerable with a statement. Prefer a question that can be answered with yes or no.
- ${limit}
- topic: a short lowercase slug naming the fact asked for, such as "device-class" or "imports-products". Questions about the same fact always share one topic, whatever their wording.`;
}

/** How to use the rationale the verdict states now, in the steps whose reasons make it up (S2, S3). */
export const CURRENT_RATIONALE_RULES = `Current rationale
If a <current_rationale> is given, it is what the article's verdict says now, written by the model or a person. Your reason replaces the part of it that covers what you decide, and a reader compares the two word by word.
- Where your conclusion and its grounds are the same as there, use its wording for your reason; do not rephrase it.
- Change only the words the material in this message makes wrong or incomplete.
- It is not a source of facts: cite only the facts listed to you, and decide from the material, not from the rationale.`;

/** Placed after the article, so the prefix every article shares stays the same (prompt caching). */
export function currentRationaleBlock(c: CurrentRationale | null | undefined): string {
  if (!c?.text.trim()) return "";
  return `<current_rationale by="${c.by}">
${c.text.trim()}
</current_rationale>

`;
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
