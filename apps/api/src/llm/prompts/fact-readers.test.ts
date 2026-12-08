/**
 * Guard for services/stale-scope.ts. Which verdict rows a changed fact marks stale rests on which steps
 * can see which facts. This test renders every step's prompt with a sentinel fact in each slot and pins
 * who reads it. If it fails, a step started (or stopped) reading facts: change `staleWhere` to match
 * before changing this test, or verdicts will look current when they are not.
 *
 * It covers the prompt side. Which facts reach a slot is chosen in services/assess.ts and
 * services/context.ts (company-level facts to S2, `factsOf(unit)` to S3), and needs the database;
 * those call sites carry a comment pointing back to stale-scope.ts.
 */
import { describe, expect, it } from "vitest";
import type { BranchCheckIn, CompanyCheckIn, FactIn, UnitCheckIn } from "../types";
import { branchCheck, companyCheck, unitCheck } from "./index";

const SENTINEL = "SENTINEL-FACT-7f3a";
const sentinel: FactIn = { id: "F-99", unitId: null, unitName: "", statement: SENTINEL, tags: [] };

const regulation = { id: "eu-ai-act", title: "Regulation (EU) 2024/1689", shortTitle: "EU AI Act" };
const article = { id: "art-6", label: "Article 6", title: "Classification rules", path: "6", text: "1. An AI system shall be considered high-risk where ..." };

const companyIn: CompanyCheckIn = { regulation, company: "Royal Philips", article, regulationFacts: [], facts: [] };
const unitIn: UnitCheckIn = {
  regulation, company: "Royal Philips", article, nature: "obligation", companyReason: "Addressed to providers.",
  regulationFacts: [], units: [{ unitId: "bu-dxr", name: "Diagnostic X-ray", kind: "unit", facts: [] }],
};
const branchIn: BranchCheckIn = {
  regulation, company: "Royal Philips", article, nature: "obligation", unitName: "Diagnostic X-ray", unitKind: "unit",
  functions: [{ functionId: "rd", key: "rd", name: "R&D", processes: [{ processId: "P-01", name: "Design", description: "" }] }],
  forcedFunctionIds: [],
};

describe("which steps read which facts (what staleWhere assumes)", () => {
  it("S2 reads company-level facts and regulation facts: the `company` row", () => {
    expect(companyCheck.user({ ...companyIn, facts: [sentinel] })).toContain(SENTINEL);
    expect(companyCheck.user({ ...companyIn, regulationFacts: [sentinel] })).toContain(SENTINEL);
  });

  it("S3 reads a unit's own facts and regulation facts: the `u:` rows", () => {
    const withUnitFact = { ...unitIn, units: [{ ...unitIn.units[0], facts: [sentinel] }] };
    expect(unitCheck.user(withUnitFact)).toContain(SENTINEL);
    expect(unitCheck.user({ ...unitIn, regulationFacts: [sentinel] })).toContain(SENTINEL);
  });

  it("S3 has no company-level slot of its own: the group node sees them as its own facts (Ctx.factsOf)", () => {
    // if this fails, S3 renders company-level facts for every unit, and every `u:` row reads them
    expect(unitCheck.user({ ...unitIn, facts: [sentinel] } as UnitCheckIn)).not.toContain(SENTINEL);
  });

  it("S4 reads no fact at all: the `f:` and `p:` rows are never marked for a fact", () => {
    // passed in through a cast: the type already has no slot for them, and this proves the prompt would not show them
    const smuggled = { ...branchIn, facts: [sentinel], regulationFacts: [sentinel], units: [{ facts: [sentinel] }] } as unknown as BranchCheckIn;
    expect(branchCheck.user(smuggled)).not.toContain(SENTINEL);
  });

  it("S4's input type has no slot that holds facts", () => {
    // a type-level check, enforced by the type-checker rather than by vitest: a fact-carrying key added to BranchCheckIn fails it
    type FactSlots<T> = { [K in keyof T]: T[K] extends FactIn[] ? K : never }[keyof T];
    const s4HasNoFactSlot: [FactSlots<BranchCheckIn>] extends [never] ? true : false = true;
    expect(s4HasNoFactSlot).toBe(true);
  });
});
