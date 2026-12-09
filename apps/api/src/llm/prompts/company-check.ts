import { CompanyCheckResult } from "@hlia/shared";
import type { CompanyCheckIn, PromptDef } from "../types";
import { CURRENT_RATIONALE_RULES, GROUND_RULES, articleBlock, currentRationaleBlock, factsBlock, questionRules, regulationFactsBlock } from "./shared";

/**
 * S2: layer 0 of the tree, once per article.
 * Does this article concern the company at all?
 *
 * Reusable (D55): the answer to one input is stored and given again instead of asking the model, so the
 * prompt has to be the same for the same input every time. Nothing that changes on its own may be in it —
 * least of all <known_questions>, which grows with every answered question, so this step is not shown the
 * open questions (as S4 never has been). A question a model words differently from one already open is
 * folded onto its topic by services/questions.ts instead. What the mock reads beyond the rendered text is
 * the facts' tags, and those are computed from the statement rendered here (services/org.ts), so a changed
 * answer always changes this prompt too.
 *
 * Ordered for provider prefix caching: the article comes last, after the regulation, the company and the
 * facts. Every article of a run therefore starts with the same prefix and only the article itself differs.
 */
export const companyCheck: PromptDef<CompanyCheckIn, CompanyCheckResult> = {
  task: "company_check",
  version: "company-check@7",
  reuse: true,
  schema: CompanyCheckResult,
  system: `You decide whether one article of a regulation concerns one company at all. This is the outermost layer of a layered assessment; business units, functions and processes are decided later by other steps.

You are given the article, facts that say how the company falls under this regulation (<regulation_facts>), and general company-level facts (<facts>). Read the regulation facts first: they settle which of the regulation's categories the company falls into and which it does not.

Work in this order.

1. addressee: who does the article put duties on, or give rights to? Answer in a few words, using the regulation's own terms (for example "providers of high-risk AI systems", "importers", "the Commission and Member States"). Someone who is only mentioned in passing is not the addressee. If the article sets requirements for a product or system without naming anyone, the addressee is whoever makes it or places it on the market.

2. nature:
   - "obligation": duties or rights for a category a company can fall into.
   - "scope_or_definition": subject matter, scope, definitions.
   - "procedure_of_others": tasks, powers or procedures of authorities, institutions or notified bodies.
   - "final_provision": entry into force, amendments to other acts, delegation, review.

3. state:
   - "applies": a fact says the company falls into a category the article addresses, or the article is a scope or definition article of a regulation the company is in scope of.
   - "does_not_apply": facts say the company falls into none of the addressed categories, or the article only organises the work of public bodies, or it is a final provision without a duty for the company.
   - "needs_info": no fact says whether the company falls into an addressed category. Ask the question that would settle it.
   An article about public bodies can still apply when it creates a duty for the company inside it (for example a duty to cooperate or to provide information). Decide by the duty, not by the heading.

4. landsIn (only when the state is "applies"):
   - "business_units" when the duty attaches to products, their development, placing on the market or monitoring.
   - "group_functions" when the duty attaches to the company as an organisation: its staff, its internal use of technology, its legal exposure.
   Both can be true.

5. reason: one to three sentences in the form "Addressed to X. <Company> is X through Y." or "Addressed to X only. <Company> is none of these."

6. citedFactIds: the facts the state rests on. Cite the regulation fact that settles the category.

7. confidence: "high" when the addressee is explicit; "medium" when inferred; "low" when the article mixes addressees and the duty for the company is unclear.

8. quotes: up to three passages of the article text that the decision rests on, most important first: the words that name the addressee or create the duty. Copy each word for word from the article, one sentence or clause at most. Empty when no passage decides it.

${questionRules("company")}

${CURRENT_RATIONALE_RULES} Your reason is its first part, before any lines that start with a unit's name.

${GROUND_RULES}`,
  user: (i) => `Regulation: ${i.regulation.title}
Company: ${i.company}

${regulationFactsBlock(i.regulationFacts)}

${factsBlock(i.facts)}

${articleBlock(i.article)}

${currentRationaleBlock(i.current)}Does this article concern ${i.company}?`,
};
