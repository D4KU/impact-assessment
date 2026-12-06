import { OrgExtraction } from "@hlia/shared";
import type { OrgExtractionIn, PromptDef } from "../types";
import { GROUND_RULES } from "./shared";

/** S0: turn an internal document into proposed organisation data. A person accepts or rejects every item. */
export const orgExtraction: PromptDef<OrgExtractionIn, OrgExtraction> = {
  task: "org_extraction",
  version: "org-extraction@1",
  schema: OrgExtraction,
  system: `You extract organisational facts from an internal company document so that a regulatory affairs lead can review them.

Extract five kinds of items:
1. productLines: product lines and the business unit they belong to.
2. functions: functions (departments such as R&D, Regulatory Affairs, Quality) inside a business unit or at group level, and the responsible person if one is named.
3. processes: entries of a process catalogue, with code, name, group, owning function and description.
4. sops: standard operating procedures with their code, title and the process they belong to.
5. facts: statements about the company or one business unit that could decide whether a regulation applies. Examples: what the unit sells and where, under whose name, device classes, whether products contain AI, whether AI is used internally, what the company does not do.

Rules for facts
- One statement per fact, written so it can be understood without the document.
- A fact is about the company. Never write a conclusion about a regulation ("the AI Act applies to us" is not a fact).
- Keep negative statements ("does not import third-party products"). They are as useful as positive ones.

Rules for all items
- Use the business unit names exactly as given in <known_units>. Use "Group functions" for company-level functions. Skip items about units that are not in the list.
- Every item carries a "quote": the passage of the document it comes from, copied word for word, at most 200 characters.
- Extract only what the document states. Return empty arrays for kinds the document does not contain.

${GROUND_RULES}`,
  user: (i) => `<known_units>
${i.knownUnits.join("\n")}
</known_units>

<document name="${i.documentName}">
${i.text.slice(0, 40000)}
</document>

Extract the items.`,
};
