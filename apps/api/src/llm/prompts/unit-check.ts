import { UnitCheckResult } from "@hlia/shared";
import type { PromptDef, UnitCheckIn } from "../types";
import { CURRENT_RATIONALE_RULES, GROUND_RULES, articleBlock, currentRationaleBlock, factsBlock, questionRules, regulationFactsBlock } from "./shared";

/**
 * S3: layer 1 of the tree. The article concerns the company; which of its units does it concern?
 *
 * Reusable (D55) for the same reason as the company check: the prompt must not change between otherwise
 * identical asks, so it carries no <known_questions> — they grow with every answered question (as S4
 * never has carried them). The topic of a question keeps its wording stable instead (services/questions.ts).
 *
 * Ordered for provider prefix caching: the units come before the article. S3 is asked once per article, so
 * the article never repeats, but the candidate units and their facts do: every article that lands in the
 * same way sends the same <unit> blocks. Keeping them ahead of the article's own text lets a provider serve
 * that block from its cache for every such call.
 */
export const unitCheck: PromptDef<UnitCheckIn, UnitCheckResult> = {
  task: "unit_check",
  version: "unit-check@8",
  reuse: true,
  schema: UnitCheckResult,
  system: `You decide which units of a company one article of a regulation concerns. An earlier step has already established that the article concerns the company, and why.

You are given the article, facts that say how the company falls under this regulation (<regulation_facts>), and the facts of each unit.

For each unit, decide in two steps.

1. Does the unit carry what brings the company under this article? The regulation facts say through which units the company falls into each category. A unit that is not among the units named for the category the article addresses is not concerned.

2. If it does: do the unit's products or activities fall under what this article regulates?
   - Does the article apply only to a category of product or activity (for example a risk class, a technology, a kind of use)? Does the unit have products or activities in that category?
   - Does the article exclude something the unit does?

Return one entry per unit, each unit exactly once:
- "applies": the facts show the unit falls under the article. Cite them.
- "does_not_apply": the facts show it does not. Cite the fact that excludes it.
- "needs_info": the facts do not settle a condition the article depends on. Ask one question about the unit, and name the function in that unit best placed to answer.

A unit described as "group" stands for the company-level functions. It applies when the duty attaches to the company as an organisation (staff, internal tools, legal exposure), not to a product.

Reasons are one or two sentences and name the deciding condition. Confidence is "high" only when a fact answers the condition directly.

${questionRules("unit")}

${CURRENT_RATIONALE_RULES} A unit's reason is the line that starts with its name.

${GROUND_RULES}`,
  user: (i) => `Regulation: ${i.regulation.title}
Company: ${i.company}

${regulationFactsBlock(i.regulationFacts)}

Units to decide:

${i.units.map((u) => `<unit id="${u.unitId}" name="${u.name}" kind="${u.kind}">
${factsBlock(u.facts)}
</unit>`).join("\n\n")}

${articleBlock(i.article)}

Result of the company-level check for this article: ${i.companyReason}
Nature of the article: ${i.nature}

${currentRationaleBlock(i.current)}Decide for every unit.`,
};
