/**
 * What D55 reuse (docs/RECHECK-FINDINGS.md, lever 2) rests on: a reusable step must ask the same
 * question for the same input, in the same words, whatever has been answered in between. The open
 * questions grow with every answer, so no prompt may list them; the topic each question carries is
 * what folds a re-asked question onto the one already in use (services/questions.ts).
 */
import { describe, expect, it } from "vitest";
import type { BranchCheckIn, CompanyCheckIn, UnitCheckIn } from "../types";
import { branchCheck, branchCheckUnitAgnostic, companyCheck, unitCheck } from "./index";

const regulation = {
  id: "eu-ai-act",
  title: "Regulation (EU) 2024/1689 laying down harmonised rules on artificial intelligence",
  shortTitle: "EU AI Act",
};
const article = {
  id: "art-6", label: "Article 6", title: "Classification rules for high-risk AI systems", path: "6",
  text: "1. Irrespective of whether an AI system is placed on the market or put into service independently of that market, that system shall be considered high-risk where it is intended to be used ...",
};
const provider = {
  id: "F-28", unitId: null, unitName: "",
  statement: "Under the EU AI Act, Royal Philips is a provider through Diagnostic X-ray: this unit places products with AI functions on the EU market under the company's name.",
  tags: ["role:provider"],
};
const established = { id: "F-11", unitId: null, unitName: "", statement: "Royal Philips is established in the Netherlands.", tags: ["eu-established"] };

const companyIn: CompanyCheckIn = {
  regulation, company: "Royal Philips", article,
  regulationFacts: [provider], facts: [established],
};

const unitIn: UnitCheckIn = {
  regulation, company: "Royal Philips", article, nature: "obligation",
  companyReason: "Addressed to providers. Royal Philips is a provider through Diagnostic X-ray.",
  regulationFacts: [provider],
  units: [{ unitId: "u:dxr", name: "Diagnostic X-ray", kind: "business_unit", facts: [established] }],
};

const branchIn: BranchCheckIn = {
  regulation, company: "Royal Philips", article, nature: "obligation",
  unitName: "Diagnostic X-ray", unitKind: "unit", forcedFunctionIds: [],
  functions: [{ functionId: "rd", key: "rd", name: "R&D", processes: [{ processId: "P-01", name: "Design", description: "" }] }],
};

describe("the reusable steps (D55)", () => {
  it("are marked reusable, so an answer stored under an input is given again without a call", () => {
    expect(companyCheck.reuse).toBe(true);
    expect(unitCheck.reuse).toBe(true);
    expect(branchCheck.reuse).toBe(true); // S4 names the unit but stays reusable per unit
    expect(branchCheckUnitAgnostic.reuse).toBe(true); // and the old shared form must stay reusable too
  });

  it("S4 names the unit by default, so a function's explanation belongs to that unit", () => {
    expect(branchCheck.user(branchIn)).toContain("Unit: Diagnostic X-ray");
    expect(branchCheck.system).toContain("The unit is named");
    expect(branchCheck.system).toContain("Do not give several functions the same sentence.");
    expect(branchCheck.version).not.toBe(branchCheckUnitAgnostic.version);
  });

  it("the unit-agnostic flag leaves the unit out again, so units share one answer", () => {
    expect(branchCheckUnitAgnostic.user(branchIn)).not.toContain("Diagnostic X-ray");
    expect(branchCheckUnitAgnostic.system).toContain("The unit is not named");
    // the old prompt version is kept: stored answers made under it remain usable when the flag is switched on
    expect(branchCheckUnitAgnostic.version).toBe("branch-check@6");
  });

  it("asks the same question for two units only with the unit-agnostic flag on", () => {
    const otherUnit = { ...branchIn, unitName: "Computed Tomography" };
    expect(branchCheck.user(branchIn)).not.toBe(branchCheck.user(otherUnit));
    expect(branchCheckUnitAgnostic.user(branchIn)).toBe(branchCheckUnitAgnostic.user(otherUnit));
  });

  it("never list the questions that are open, which grow with every answered question", () => {
    // if this fails, the prompt changes as questions are answered and the step can never hit its
    // stored answer again — the churn the reuse exists to take away (D55)
    expect(companyCheck.system).not.toContain("<known_questions>");
    expect(companyCheck.user(companyIn)).not.toContain("<known_questions>");
    expect(unitCheck.system).not.toContain("<known_questions>");
    expect(unitCheck.user(unitIn)).not.toContain("<known_questions>");
  });

  it("keep the question rules that stand on their own, and drop the one about a listed wording", () => {
    expect(companyCheck.system).toContain("Ask at most one question.");
    expect(unitCheck.system).toContain("Ask at most one question per unit.");
    expect(companyCheck.system).toContain("always share one topic");
    expect(companyCheck.system).not.toContain("copy its wording"); // nothing lists a wording to copy
    expect(unitCheck.system).not.toContain("listed inside that unit");
  });

  it("S4 asks no question: its input holds no fact that could answer one", () => {
    // a process-catalogue gap is stated in the reason, with low confidence (D30); a "needs_info"
    // question at this layer could never be settled by a company fact
    for (const def of [branchCheck, branchCheckUnitAgnostic]) {
      expect(def.system).not.toContain('- "needs_info"');
      expect(def.system).not.toContain("Ask at most two questions");
      expect(def.system).toContain("no process in the catalogue covers");
      expect(def.system).toContain('confidence "low"');
    }
  });

  it("still carry what the answer rests on: the article, the regulation facts, each unit's facts", () => {
    const company = companyCheck.user(companyIn);
    expect(company).toContain("Classification rules for high-risk AI systems");
    expect(company).toContain("is a provider through Diagnostic X-ray");
    expect(company).toContain("Royal Philips is established in the Netherlands.");

    const units = unitCheck.user(unitIn);
    expect(units).toContain('name="Diagnostic X-ray"');
    expect(units).toContain("Royal Philips is established in the Netherlands.");
    expect(units).toContain("Result of the company-level check for this article");
  });
});
