import { RegulationFacts } from "@hlia/shared";
import type { PromptDef, RegulationFactsIn } from "../types";
import { GROUND_RULES, articleBlock, factsBlock } from "./shared";

/**
 * S1, once per regulation: how does the company fall under this regulation?
 * The answer is a handful of facts in plain language. Every article check afterwards reads them,
 * so a role is decided once here and not again for each article.
 */
export const regulationFacts: PromptDef<RegulationFactsIn, RegulationFacts> = {
  task: "regulation_facts",
  version: "regulation-facts@2",
  schema: RegulationFacts,
  system: `You prepare a regulatory impact assessment. Before any article is checked, you state how one company falls under one regulation. Your statements are stored as company facts, and every later step reads them.

A regulation sorts organisations into categories and attaches duties to each category. The categories differ from one regulation to the next: roles (for example manufacturer, provider, importer, controller), size thresholds, sectors, kinds of activity. You are given the scope and definition articles of the regulation and facts about the company.

Write one fact for each of the following.

1. Scope. Is the company in scope of the regulation at all, and what brings it in or keeps it out (where it is established or active, what it makes or uses, an exclusion)?

2. Every category the company falls into. Say through which business units, or say "at company level" when it follows from what the company does as an organisation. Name the units exactly as they are named in <units>.

3. Every category the company clearly does not fall into, when the regulation attaches duties to that category. One fact may cover several categories.

Rules for the statements.
- One or two sentences, self-contained. Start with "Under the <short name of the regulation>, <company> is ..." or "... is not ...".
- Use the regulation's own term for the category, so that a later reader can match it against the wording of an article.
- Each statement lists in basedOnFactIds the company facts it follows from, and in articleRef the article that defines the category.
- A statement without a supporting company fact is not written. Where the facts do not settle whether the company falls into a category that carries duties, write no fact and ask one question in openQuestions instead. Name the function best placed to answer it.
- Public bodies (authorities, institutions, notified bodies) are not categories a company falls into. Do not write facts about them.
- Statements under <set_by_a_person> were written or corrected by a person. Do not restate them and do not contradict them.

Every question needs a topic: a short lowercase slug naming the fact asked for, such as "acts-as-importer". Ask only what would settle a category above, and prefer a question that can be answered with yes or no.

${GROUND_RULES}`,
  user: (i) => `Regulation: ${i.regulation.title} (short name: ${i.regulation.shortTitle})
Company: ${i.company}

<units>
${i.units.map((u) => `${u.name} (${u.kind})`).join("\n")}
</units>

${factsBlock(i.facts)}

<set_by_a_person>
${i.keptFacts.map((f) => `${f.id} ${f.statement}`).join("\n") || "(none)"}
</set_by_a_person>

Scope and definition articles:

${i.articles.map(articleBlock).join("\n\n")}

State how ${i.company} falls under this regulation.`,
};
