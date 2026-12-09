/**
 * Prompts are ordered for provider prefix caching: the part that is the same from one call to the next
 * comes first, the article (the part that changes) last. These tests pin that order. If a later edit puts
 * a per-article block in front of a shared one, every call turns into a cache miss and the saving is gone
 * silently — no verdict changes, so the smoke test would not notice.
 *
 * S0, S1, S5 and S6 are not covered on purpose: S0 runs once per document, S5 once per process and S6
 * once per owner, and S1 once per regulation. Reordering them buys little: there is no long run of calls
 * whose prefix they could share. S2 is covered because it is asked once per article.
 */
import { describe, expect, it } from "vitest";
import type { BranchCheckIn, CompanyCheckIn, FactIn, UnitCheckIn } from "../types";
import { branchCheck, companyCheck, unitCheck } from "./index";

const regulation = { id: "eu-ai-act", title: "Regulation (EU) 2024/1689", shortTitle: "EU AI Act" };
const articleA = { id: "art-6", label: "Article 6", title: "Classification rules", path: "6", text: "First article body." };
const articleB = { id: "art-9", label: "Article 9", title: "Risk management", path: "9", text: "Second article body." };

const fact: FactIn = { id: "F-11", unitId: null, unitName: "", statement: "The company is established in the Netherlands.", tags: [] };
const unit = (id: string, name: string) => ({ unitId: id, name, kind: "unit", facts: [fact] });

/** The longest prefix two prompts share: what a provider can serve from cache when the second call arrives. */
function sharedPrefix(a: string, b: string): string {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  return a.slice(0, i);
}

describe("prompt order for provider prefix caching", () => {
  it("S2 puts the regulation and facts before the article", () => {
    const base = { regulation, company: "Royal Philips", regulationFacts: [fact], facts: [fact] };
    const a = companyCheck.user({ ...base, article: articleA } as CompanyCheckIn);
    const b = companyCheck.user({ ...base, article: articleB } as CompanyCheckIn);
    const shared = sharedPrefix(a, b);

    expect(shared).toContain("</facts>");
    expect(shared).not.toContain(articleA.text);
    expect(shared).not.toContain(articleB.text);
  });

  it("S3 puts the units before the article", () => {
    const base = {
      regulation, company: "Royal Philips", nature: "obligation", companyReason: "Addressed to providers.",
      regulationFacts: [fact], units: [unit("u:dxr", "Diagnostic X-ray"), unit("u:ct", "Computed Tomography")],
    };
    const a = unitCheck.user({ ...base, article: articleA } as UnitCheckIn);
    const b = unitCheck.user({ ...base, article: articleB } as UnitCheckIn);
    const shared = sharedPrefix(a, b);

    expect(shared).toContain("</unit>");
    expect(shared).toContain("Diagnostic X-ray");
    expect(shared).toContain("Computed Tomography");
    expect(shared).not.toContain(articleA.text);
    expect(shared).not.toContain(articleB.text);
  });

  it("S2 and S3 give the verdict's current rationale after the article, and leave the block out when there is none", () => {
    const current = { text: "Addressed to providers. Royal Philips is a provider.", by: "person" as const };
    const company = { regulation, company: "Royal Philips", regulationFacts: [fact], facts: [fact], article: articleA };
    const units = { ...company, nature: "obligation", companyReason: "Addressed to providers.", units: [unit("u:dxr", "Diagnostic X-ray")] };
    for (const prompt of [companyCheck.user({ ...company, current }), unitCheck.user({ ...units, current })]) {
      expect(prompt).toContain('<current_rationale by="person">');
      expect(prompt.indexOf(current.text)).toBeGreaterThan(prompt.indexOf(articleA.text));
    }
    expect(companyCheck.user({ ...company, current: null })).not.toContain("<current_rationale");
    expect(unitCheck.user(units)).not.toContain("<current_rationale");
  });

  it("S4 puts the functions before the article", () => {
    const base = {
      regulation, company: "Royal Philips", nature: "obligation", unitName: "Diagnostic X-ray", unitKind: "unit", forcedFunctionIds: [],
      functions: [
        { functionId: "rd", key: "rd", name: "R&D", processes: [{ processId: "PD-04", name: "Manage AI models", description: "Training data." }] },
        { functionId: "quality", key: "quality", name: "Quality", processes: [{ processId: "QM-02", name: "Risk management", description: "Risk system." }] },
      ],
    };
    const a = branchCheck.user({ ...base, article: articleA } as BranchCheckIn);
    const b = branchCheck.user({ ...base, article: articleB } as BranchCheckIn);
    const shared = sharedPrefix(a, b);

    expect(shared).toContain("</functions>");
    expect(shared).toContain("Manage AI models");
    expect(shared).toContain("Risk management");
    expect(shared).not.toContain(articleA.text);
    expect(shared).not.toContain(articleB.text);
  });
});
