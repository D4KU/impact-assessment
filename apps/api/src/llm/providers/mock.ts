/**
 * Mock provider.
 *
 * Returns schema-valid output for every AI step without a model, from keyword heuristics over the same
 * structured input a real prompt is built from. It exists so the whole system can be built, clicked through
 * and demonstrated before a model is chosen. Its verdicts are plausible, not correct: they are not an assessment.
 *
 * Replace it by setting LLM_PROVIDER to a real provider. Nothing outside this folder knows the mock exists.
 *
 * One file per step in mock-steps/ (shared.ts holds what several steps use); the keyword tables are in
 * mock-knowledge.ts. A new step needs a case below and a file there.
 */
import { env } from "../../env";
import type {
  BranchCheckIn, CompanyCheckIn, HandoffScopeIn, LlmProvider, NotificationIn, OrgExtractionIn, ProviderRequest,
  RegulationFactsIn, StructureExtractionIn, UnitCheckIn,
} from "../types";
import { branchCheck } from "./mock-steps/branch-check";
import { companyCheck } from "./mock-steps/company-check";
import { orgExtraction } from "./mock-steps/org-extraction";
import { regulationFacts } from "./mock-steps/regulation-facts";
import { structureExtraction } from "./mock-steps/structure-extraction";
import { handoffScope, notification } from "./mock-steps/templates";
import { unitCheck } from "./mock-steps/unit-check";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function mockProvider(): LlmProvider {
  return {
    name: "mock",
    model: "mock-heuristics-v1",
    // the mock is one set of heuristics: a model setting per step has nothing to choose between
    modelFor: () => "mock-heuristics-v1",
    async generate(req: ProviderRequest): Promise<unknown> {
      if (env.mockLatencyMs > 0) await sleep(env.mockLatencyMs);
      switch (req.task) {
        case "structure_extraction": return structureExtraction(req.input as StructureExtractionIn);
        case "org_extraction": return orgExtraction(req.input as OrgExtractionIn);
        case "regulation_facts": return regulationFacts(req.input as RegulationFactsIn);
        case "company_check": return companyCheck(req.input as CompanyCheckIn);
        case "unit_check": return unitCheck(req.input as UnitCheckIn);
        case "branch_check": return branchCheck(req.input as BranchCheckIn);
        case "handoff_scope": return handoffScope(req.input as HandoffScopeIn);
        case "notification": return notification(req.input as NotificationIn);
      }
    },
  };
}
