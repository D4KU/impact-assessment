import { describe, expect, it } from "vitest";
import { PUBLIC_BODY_TERMS, UMBRELLA_TERMS, countAll, roleRegex, roleTerms, tagFact } from "./mock-knowledge";

const AI_ACT = "Regulation (EU) 2024/1689 laying down harmonised rules on artificial intelligence";
const MDR = "Regulation (EU) 2017/745 on medical devices";

describe("roleRegex", () => {
  it("matches a role in the singular and the plural, in any case", () => {
    expect("Providers and one provider".match(roleRegex("provider"))).toHaveLength(2);
    expect("IMPORTERS".match(roleRegex("importer"))).toHaveLength(1);
  });

  it("matches whole words only", () => {
    expect(roleRegex("provider").test("the providership")).toBe(false);
    expect(roleRegex("operator").test("cooperator")).toBe(false);
  });

  it("matches multi-word roles", () => {
    expect(roleRegex("authorised representative").test("the Authorised Representatives of providers")).toBe(true);
  });

  it("handles a name that ends in y", () => {
    expect("authority and authorities".match(roleRegex("authority"))).toHaveLength(2);
  });

  it("escapes characters that are special in a regular expression", () => {
    expect(() => roleRegex("a+b(")).not.toThrow();
  });
});

describe("roleTerms", () => {
  it("knows the roles of the AI Act and not those of the MDR", () => {
    expect(roleTerms(AI_ACT)).toEqual(expect.arrayContaining(["provider", "deployer", "importer", "distributor"]));
    expect(roleTerms(AI_ACT)).not.toContain("manufacturer");
  });

  it("knows the roles of the MDR and not those of the AI Act", () => {
    expect(roleTerms(MDR)).toEqual(expect.arrayContaining(["manufacturer", "importer", "distributor"]));
    expect(roleTerms(MDR)).not.toContain("deployer");
  });

  it("lists the umbrella terms of each regulation", () => {
    for (const title of [AI_ACT, MDR]) {
      expect(roleTerms(title).some((t) => UMBRELLA_TERMS.includes(t))).toBe(true);
    }
  });
});

describe("countAll", () => {
  it("counts a phrase without regard to case", () => {
    expect(countAll("Risk management, risk analysis and RISK", "risk")).toBe(3);
  });

  it("treats the phrase as text, not as a pattern", () => {
    expect(countAll("a.b and axb", "a.b")).toBe(1);
    expect(countAll("(see Article 5)", "(see")).toBe(1);
  });

  it("is zero when the phrase is absent", () => {
    expect(countAll("nothing here", "logging")).toBe(0);
  });
});

describe("PUBLIC_BODY_TERMS", () => {
  const hits = (text: string) => PUBLIC_BODY_TERMS.reduce((s, re) => s + (text.match(re) ?? []).length, 0);

  it("recognises public bodies", () => {
    expect(hits("The Commission and the Member States shall inform the notifying authority.")).toBeGreaterThanOrEqual(3);
  });

  it("does not count companies", () => {
    expect(hits("The provider shall inform the deployer.")).toBe(0);
  });
});

describe("tagFact: general company facts", () => {
  it("tags what a unit places on the EU market", () => {
    expect(tagFact("Diagnostic X-ray places imaging systems on the EU market.")).toContain("places-on-eu-market");
  });

  it("tags where the company is established", () => {
    expect(tagFact("Royal Philips is established in the Netherlands.")).toContain("eu-established");
  });

  it("tags an AI function in a product", () => {
    expect(tagFact("The imaging software includes AI-based reconstruction.")).toContain("ai-in-product");
  });

  it("tags a product without AI as the opposite, not as AI", () => {
    const tags = tagFact("The unit's portfolio contains no AI function.");
    expect(tags).toContain("not:ai-in-product");
    expect(tags).not.toContain("ai-in-product");
  });

  it("tags internal use of AI apart from AI in a product", () => {
    const tags = tagFact("Royal Philips uses AI tools internally for HR screening.");
    expect(tags).toContain("uses-ai-internally");
    expect(tags).not.toContain("ai-in-product");
  });

  it("tags the device class", () => {
    expect(tagFact("The software is a Class IIb medical device.")).toContain("device-class");
    expect(tagFact("The software is a Class III medical device.")).toContain("device-class");
  });

  it("tags a company that does not develop general-purpose AI models", () => {
    expect(tagFact("The company does not develop general-purpose AI models.")).toEqual(["not:gpai-provider"]);
  });

  it("tells importing from not importing", () => {
    expect(tagFact("Royal Philips imports third-party products.")).toEqual(["imports"]);
    expect(tagFact("The company does not import third-party products.")).toEqual(["not:imports"]);
  });

  it("gives a bare yes or no the meaning of its question", () => {
    expect(tagFact("Does any unit act as importer? Answer: No.")).toEqual(["not:imports"]);
    expect(tagFact("Does any unit act as importer? Answer: Yes, one unit.")).toEqual(["imports"]);
    expect(tagFact("Does any unit act as distributor? Answer: No.")).toEqual(["not:distributes"]);
  });

  it("gives no tag to a statement it cannot read", () => {
    expect(tagFact("The canteen opens at noon.")).toEqual([]);
  });
});

describe("tagFact: how the company falls under a regulation", () => {
  const about = (statement: string) => tagFact(statement, true).sort();

  it("reads the classification before the colon", () => {
    expect(about("Under the EU AI Act, Royal Philips is in scope: it places AI systems on the EU market.")).toEqual(["in-scope"]);
    expect(about("Under the EU AI Act, Royal Philips is not in scope: it places no AI systems on the EU market.")).toEqual(["not:in-scope"]);
  });

  it("ignores what the explanation after the colon says", () => {
    // "deployer" and "importer" appear only in the explanation
    expect(about("Under the EU AI Act, Royal Philips is a provider through Diagnostic X-ray: it is neither a deployer nor an importer here.")).toEqual(["role:provider"]);
  });

  it("tells a role held from a role not held", () => {
    expect(about("Under the EU AI Act, Royal Philips is a provider through Diagnostic X-ray: this unit places products on the market.")).toEqual(["role:provider"]);
    expect(about("Under the EU AI Act, Royal Philips is not an importer: a company fact states that it does not import.")).toEqual(["not-role:importer"]);
  });

  it("reads two roles in one sentence on their own side of 'but'", () => {
    expect(about("Under the EU AI Act, Royal Philips is a provider but not a deployer: see below.")).toEqual(["not-role:deployer", "role:provider"]);
  });
});
