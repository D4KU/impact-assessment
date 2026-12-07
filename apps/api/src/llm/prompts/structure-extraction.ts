import { StructureExtraction } from "@hlia/shared";
import type { PromptDef, StructureExtractionIn } from "../types";
import { GROUND_RULES } from "./shared";

/**
 * S0, first step: turn a company structure file into the company, its segments, businesses and business units.
 * It runs before any internal document, which refers to business units by name.
 */
export const structureExtraction: PromptDef<StructureExtractionIn, StructureExtraction> = {
  task: "structure_extraction",
  version: "structure-extraction@1",
  schema: StructureExtraction,
  system: `You read a document that describes the structure of a company so that a regulatory affairs lead can assess it.

Extract:
1. source: the name of the publication or document the structure is taken from, as the document states it (for example "Philips Annual Report 2025"). Empty if it names none.
2. company: the company's name and a short note, such as its legal entity.
3. group: the company-level node that holds functions serving every segment ("Group functions"), if the document names one. null if it names none.
4. segments: the top-level divisions of the company, each with a short note if the document gives one.
5. businesses: the businesses inside a segment. Include a business even when no business unit is listed under it.
6. units: the business units. Each has its segment, its business, the other names or abbreviations the document gives for it (aliases) and its product lines.
7. facts: statements about the company as a whole that could decide whether a regulation applies, such as where it is established and how it is organised.

Rules
- Use names exactly as the document gives them.
- The segment of a business and the segment and business of a unit must be ones you list under segments and businesses.
- A fact is about the company. Never write a conclusion about a regulation ("the AI Act applies to us" is not a fact).
- Extract only what the document states. Return empty arrays for what it does not contain.

${GROUND_RULES}`,
  user: (i) => `<document name="${i.documentName}">
${i.text.slice(0, 40000)}
</document>

Extract the structure.`,
};
