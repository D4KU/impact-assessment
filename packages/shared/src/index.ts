/**
 * Shared schemas and types.
 *
 * The zod schemas below are the contract for every AI step (spec section 7.2).
 * A model provider must return JSON that passes them; the mock provider does too.
 */
import { z } from "zod";

// ------------------------------------------------------------ common

export const OpenQuestion = z.object({
  question: z.string().min(5),
  topic: z.string().describe("Short lowercase slug naming the fact asked about, such as 'device-class'. The same fact always gets the same topic, whatever the wording."),
  askFunction: z.string().nullable().describe("Name of the function best placed to answer, or null"),
});
export type OpenQuestion = z.infer<typeof OpenQuestion>;

/**
 * What makes two questions the same one: the topic, or the exact wording for a question without one
 * (stored before topics existed). Always together with the unit, since one fact is asked per unit.
 */
export function questionKey(q: { question: string; topic?: string | null }, unitId: string | null): string {
  const topic = q.topic ? slug(q.topic) : "";
  return topic ? `t:${topic}|${unitId ?? ""}` : `${q.question}|${unitId ?? ""}`;
}

export const Confidence = z.enum(["low", "medium", "high"]);

/** State vocabulary used on every tree node, whatever the layer. */
export type NodeState = "applies" | "not" | "needs_info" | "unchecked";

// ------------------------------------------------------------ S0 company structure (first step, before any internal document)

/**
 * The structure of a company as a file describes it: company, segments, businesses, business units with their
 * aliases and product lines, and the facts about the company as a whole. Read once, before any internal document:
 * the documents that follow refer to business units by name.
 */
export const StructureExtraction = z.object({
  source: z.string().describe("Name of the publication or document the structure is taken from, as the document states it. Empty if it names none."),
  company: z.object({
    name: z.string().describe("Name of the company"),
    note: z.string().describe("A short note such as the legal entity, empty if none"),
  }),
  group: z.object({ name: z.string(), note: z.string() }).nullable()
    .describe("The company-level node for functions that serve every segment, or null if the document names none"),
  segments: z.array(z.object({ name: z.string(), note: z.string() })),
  businesses: z.array(z.object({
    segment: z.string().describe("Name of the segment, as listed under segments"),
    name: z.string(),
  })),
  units: z.array(z.object({
    segment: z.string(),
    business: z.string().describe("Name of the business, as listed under businesses"),
    name: z.string().describe("Name of the business unit"),
    aliases: z.array(z.string()).describe("Other names or abbreviations the document gives for the unit"),
    productLines: z.array(z.string()),
  })),
  facts: z.array(z.object({
    statement: z.string().describe("One statement about the company as a whole. Never a conclusion about a regulation."),
  })),
});
export type StructureExtraction = z.infer<typeof StructureExtraction>;

// ------------------------------------------------------------ S0 organisation extraction

export const OrgExtraction = z.object({
  productLines: z.array(z.object({
    unit: z.string().describe("Name of the business unit exactly as in the list of known units"),
    name: z.string(),
    description: z.string(),
    quote: z.string().describe("Passage of the document this was taken from"),
  })),
  functions: z.array(z.object({
    unit: z.string().describe("Business unit name, or 'Group functions' for company-level functions"),
    name: z.string(),
    owner: z.string().describe("Responsible person, empty if not stated"),
    quote: z.string(),
  })),
  processes: z.array(z.object({
    code: z.string(),
    name: z.string(),
    group: z.string(),
    ownerFunction: z.string().describe("Name of the function that owns the process"),
    description: z.string(),
    quote: z.string(),
  })),
  sops: z.array(z.object({
    code: z.string(),
    title: z.string(),
    processCode: z.string(),
    quote: z.string(),
  })),
  facts: z.array(z.object({
    unit: z.string().nullable().describe("Business unit the fact is about, or null for the whole company"),
    statement: z.string().describe("One statement about the company. Never a conclusion about a regulation."),
    quote: z.string(),
  })),
});
export type OrgExtraction = z.infer<typeof OrgExtraction>;

// ------------------------------------------------------------ S1 regulation facts (once per regulation)

/**
 * How the company falls under one regulation, stated as facts.
 * There is no role structure: a role the company holds ("is a provider") is a statement like any other,
 * and so is a size threshold or a sector the regulation sorts companies by.
 */
export const RegulationFacts = z.object({
  facts: z.array(z.object({
    statement: z.string().min(10).describe("One self-contained statement that names the regulation and the company"),
    articleRef: z.string().describe("The article the statement rests on, e.g. 'Article 3'"),
    basedOnFactIds: z.array(z.string()).describe("Company facts the statement follows from"),
  })),
  openQuestions: z.array(OpenQuestion),
});
export type RegulationFacts = z.infer<typeof RegulationFacts>;

// ------------------------------------------------------------ S2 company check (layer 0, per article)

export const ArticleNature = z.enum(["obligation", "scope_or_definition", "procedure_of_others", "final_provision"]);

export const CompanyCheckResult = z.object({
  addressee: z.string().describe("Who the article puts duties on or gives rights to, in a few words. Empty when nobody."),
  nature: ArticleNature,
  state: z.enum(["applies", "does_not_apply", "needs_info"]),
  reason: z.string().describe("One to three sentences"),
  citedFactIds: z.array(z.string()),
  confidence: Confidence,
  landsIn: z.array(z.enum(["business_units", "group_functions"])),
  openQuestions: z.array(OpenQuestion),
  quotes: z.array(z.string()).describe("Up to three passages copied word for word from the article text that the decision rests on"),
});
export type CompanyCheckResult = z.infer<typeof CompanyCheckResult>;

// ------------------------------------------------------------ S3 business-unit check (layer 1)

export const UnitCheckResult = z.object({
  units: z.array(z.object({
    unitId: z.string(),
    state: z.enum(["applies", "does_not_apply", "needs_info"]),
    reason: z.string(),
    citedFactIds: z.array(z.string()),
    confidence: Confidence,
    openQuestions: z.array(OpenQuestion),
  })),
});
export type UnitCheckResult = z.infer<typeof UnitCheckResult>;

// ------------------------------------------------------------ S4 function and process check (layers 2 and 3)

export const BranchCheckResult = z.object({
  functions: z.array(z.object({
    functionId: z.string(),
    state: z.enum(["responsible", "not_responsible", "needs_info"]),
    lead: z.boolean(),
    reason: z.string().describe("One sentence, also when not responsible"),
    confidence: Confidence,
    processes: z.array(z.object({ processId: z.string(), reason: z.string() })),
  })),
  openQuestions: z.array(OpenQuestion),
});
export type BranchCheckResult = z.infer<typeof BranchCheckResult>;

// ------------------------------------------------------------ S5 / S6 text steps

export const HandoffScope = z.object({ processScope: z.string() });
export type HandoffScope = z.infer<typeof HandoffScope>;

export const NotificationDraft = z.object({ subject: z.string(), body: z.string() });
export type NotificationDraft = z.infer<typeof NotificationDraft>;

// ------------------------------------------------------------ helpers shared by API and web

/** Maps a function name to a stable function type key, so "R&D" in two units is the same kind of function. */
export function functionKey(name: string): string {
  const n = name.toLowerCase();
  const rules: Array<[RegExp, string]> = [
    [/responsible ai|ai office|ai governance/, "rai"],
    [/regulatory/, "ra"],
    [/post[- ]market|vigilance|surveillance/, "pms"],
    [/quality/, "quality"],
    [/clinical|medical affairs/, "clinical"],
    [/security/, "security"],
    [/privacy|data protection/, "privacy"],
    [/r&d|research|development|engineering/, "rd"],
    [/marketing|product management|portfolio/, "marketing"],
    [/procurement|purchasing|supplier/, "procurement"],
    [/operations|supply chain|manufactur/, "operations"],
    [/service|customer support/, "service"],
    [/legal|compliance/, "legal"],
    [/people|human resources|\bhr\b/, "people"],
    [/\bit\b|information technology/, "it"],
  ];
  for (const [re, key] of rules) if (re.test(n)) return key;
  return slug(name);
}

export function slug(s: string): string {
  return s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/**
 * True when two references name the same kind of function. A model may see a function as a display name
 * ("Regulatory Affairs"), a stable key ("ra"), the id it was given ("ra", or "ra-2" for a second function
 * of that kind) or a slug ("regulatory-affairs"); all of them are accepted, case-insensitively.
 */
export function sameFunction(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const x = a.trim().toLowerCase(), y = b.trim().toLowerCase();
  if (!x || !y) return false;
  return x === y || slug(a) === slug(b) || functionKey(a) === functionKey(b);
}

/**
 * The people who can act in the prototype. There is no login: the top bar switches between them.
 * A lead sees and does everything. A function owner sees what concerns the functions that name them as owner in the
 * organisation data (matched by name), so those names are those of the illustrative functions document. A unit owner
 * sees every function of one business unit, named by `unit`, and does not need to appear in that document.
 */
export const PERSONAS = [
  { id: "david", name: "David", role: "lead", title: "RA lead, owns the assessment" },
  { id: "clara", name: "Clara Fischer", role: "owner", title: "Function owner, Regulatory Affairs (IGT Systems)" },
  { id: "victor", name: "Victor Maas", role: "owner", title: "Function owner, Legal (Group functions)" },
  { id: "sanne", name: "Sanne de Vries", role: "unit", title: "Business unit owner, IGT Systems", unit: "Image Guided Therapy Systems" },
] as const;
