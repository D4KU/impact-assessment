import type { z } from "zod";

export type TaskName =
  | "structure_extraction"
  | "org_extraction"
  | "regulation_facts"
  | "company_check"
  | "unit_check"
  | "branch_check"
  | "handoff_scope"
  | "notification";

/**
 * One AI step: a versioned prompt, the structured input it is built from,
 * and the schema its output must pass.
 */
export interface PromptDef<I, O> {
  task: TaskName;
  version: string;
  /**
   * The answer to one input is stored and given again when the same input comes back, without a call.
   * Only for steps whose input holds everything the answer depends on (spec 7.9, D55).
   */
  reuse?: boolean;
  schema: z.ZodType<O>;
  system: string;
  user(input: I): string;
}

export interface ProviderRequest {
  task: TaskName;
  /** the model for this step, as the provider's modelFor(task) names it */
  model: string;
  system: string;
  user: string;
  /** JSON schema of the expected output, for providers with constrained decoding. */
  jsonSchema: Record<string, unknown>;
  /** The structured input the prompt was built from. Real providers ignore it; the mock works from it. */
  input: unknown;
}

/**
 * The single seam between the app and a model.
 * Add a provider by implementing this interface and registering it in llm/index.ts.
 */
export interface LlmProvider {
  name: string;
  /** the default model */
  model: string;
  /** the model that answers one step: the default unless the step has its own setting */
  modelFor(task: TaskName): string;
  generate(req: ProviderRequest): Promise<unknown>;
}

// ------------------------------------------------------------ step inputs

export type RegulationIn = { id: string; title: string; shortTitle: string };
export type ArticleIn = { id: string; label: string; title: string; path: string; text: string };
export type FactIn = { id: string; unitId: string | null; unitName: string; statement: string; tags: string[] };

export type StructureExtractionIn = { documentName: string; text: string };
export type OrgExtractionIn = { documentName: string; text: string; knownUnits: string[] };

export type RegulationFactsIn = {
  regulation: RegulationIn; company: string;
  /** the scope and definition articles */
  articles: ArticleIn[];
  units: Array<{ name: string; kind: string }>;
  facts: FactIn[];
  /** statements about this regulation that a person wrote or edited: not to be restated or contradicted */
  keptFacts: FactIn[];
};

/**
 * The rationale the article's verdict states now: the latest version on its stack, by the model or a person.
 * Given so a new answer keeps the words that still hold and the diff between versions shows only what changed.
 */
export type CurrentRationale = { text: string; by: "model" | "person" };

export type CompanyCheckIn = {
  regulation: RegulationIn; company: string; article: ArticleIn;
  current?: CurrentRationale | null;
  /** how the company falls under this regulation */
  regulationFacts: FactIn[];
  /** company-level facts that hold for every regulation */
  facts: FactIn[];
};

export type UnitCheckIn = {
  regulation: RegulationIn; company: string; article: ArticleIn;
  current?: CurrentRationale | null;
  nature: string; companyReason: string;
  regulationFacts: FactIn[];
  units: Array<{ unitId: string; name: string; kind: string; facts: FactIn[] }>;
};

/**
 * S4 names the unit by default, so a function's answer explains the verdict for that unit (one stored answer
 * per unit and article). With LLM_BRANCH_CHECK_UNIT_AGNOSTIC=1 the prompt leaves the unit out, and units with
 * the same functions and processes share one answer through PromptDef.reuse. No fact about a unit enters
 * either prompt.
 */
export type BranchCheckIn = {
  regulation: RegulationIn; company: string; article: ArticleIn;
  nature: string;
  /** The unit whose functions these are. Left out of the prompt by LLM_BRANCH_CHECK_UNIT_AGNOSTIC=1. */
  unitName: string;
  /** "unit" or "group": what kind of unit the functions belong to */
  unitKind: string;
  functions: Array<{
    /** the same for the same kind of function in every unit ("rd", "quality"); mapped to the unit's own function afterwards */
    functionId: string; key: string; name: string;
    processes: Array<{ processId: string; name: string; description: string }>;
  }>;
  /** Functions a reviewer has decided are responsible; the model only chooses their processes. */
  forcedFunctionIds: string[];
};

export type HandoffScopeIn = {
  regulation: RegulationIn; company: string; scopeName: string;
  process: { id: string; name: string; description: string };
  units: string[];
  articles: Array<{ label: string; title: string; reason: string }>;
};

export type NotificationIn = {
  regulation: RegulationIn; sender: string;
  owner: string; functionName: string; unitName: string;
  items: Array<{ label: string; title: string; lead: boolean; processes: string[] }>;
  questions: string[];
};
