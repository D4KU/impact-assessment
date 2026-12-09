import { describe, expect, it } from "vitest";
import {
  BranchCheckResult, CompanyCheckResult, HandoffScope, NotificationDraft, OrgExtraction, RegulationFacts, StructureExtraction, UnitCheckResult,
} from "@hlia/shared";
import { mockProvider } from "./mock";
import { tagFact } from "./mock-knowledge";
import type {
  ArticleIn, BranchCheckIn, CompanyCheckIn, FactIn, HandoffScopeIn, NotificationIn, OrgExtractionIn, RegulationFactsIn,
  TaskName, UnitCheckIn,
} from "../types";

// MOCK_LATENCY_MS is set to 0 in vitest.config.mts. The tests call the mock the way llm/index.ts does: through generate().
const mock = mockProvider();
const run = (task: TaskName, input: unknown) =>
  mock.generate({ task, model: "test", system: "", user: "", jsonSchema: {}, input });

const COMPANY = "Royal Philips";
const regulation = { id: "eu-ai-act", title: "Regulation (EU) 2024/1689 laying down harmonised rules on artificial intelligence", shortTitle: "EU AI Act" };

const article = (label: string, title: string, text: string, path = ""): ArticleIn =>
  ({ id: label.toLowerCase().replace(/\s+/g, "-"), label, title, path, text });
/** A statement about how the company falls under the regulation, tagged the way the app tags it. */
const regFact = (id: string, statement: string): FactIn => ({ id, unitId: null, unitName: COMPANY, statement, tags: tagFact(statement, true) });
const companyFact = (id: string, statement: string, unitId: string | null = null, unitName = COMPANY): FactIn =>
  ({ id, unitId, unitName, statement, tags: tagFact(statement) });

const PROVIDER_VIA_XRAY = regFact("rf-provider", "Under the EU AI Act, Royal Philips is a provider through Diagnostic X-ray: this unit places products with AI functions on the EU market under the company's name.");
const NOT_DEPLOYER = regFact("rf-deployer", "Under the EU AI Act, Royal Philips is not a deployer: no company fact says that it uses AI systems under its own authority.");
const IN_SCOPE = regFact("rf-inscope", "Under the EU AI Act, Royal Philips is in scope: it is established in the Union and places AI systems on the EU market.");
const OUT_OF_SCOPE = regFact("rf-scope", "Under the EU AI Act, Royal Philips is not in scope: it places no AI systems on the EU market.");

const PROVIDER_ARTICLE = article("Article 16", "Obligations of providers of high-risk AI systems", "Providers of high-risk AI systems shall have a quality management system in place.");
const DEPLOYER_ARTICLE = article("Article 26", "Obligations of deployers of high-risk AI systems", "Deployers of high-risk AI systems shall take appropriate technical and organisational measures.");

// ------------------------------------------------------------ the provider itself

describe("mock provider", () => {
  it("names itself and uses one model for every step", () => {
    expect(mock.name).toBe("mock");
    expect(mock.modelFor("branch_check")).toBe(mock.model);
    expect(mock.modelFor("company_check")).toBe(mock.model);
  });
});

// ------------------------------------------------------------ S2: company check

describe("company_check", () => {
  const check = async (over: Partial<CompanyCheckIn> & { article: ArticleIn }) => {
    const input: CompanyCheckIn = { regulation, company: COMPANY, regulationFacts: [PROVIDER_VIA_XRAY], facts: [], ...over };
    return CompanyCheckResult.parse(await run("company_check", input));
  };

  it("applies when the article addresses a role the company holds, and cites the fact that says so", async () => {
    const r = await check({ article: PROVIDER_ARTICLE });
    expect(r.state).toBe("applies");
    expect(r.nature).toBe("obligation");
    expect(r.addressee).toBe("providers");
    expect(r.citedFactIds).toContain("rf-provider");
    expect(r.landsIn).toContain("business_units");
  });

  it("quotes the passages it relied on word for word from the article", async () => {
    const r = await check({ article: PROVIDER_ARTICLE });
    expect(r.quotes.length).toBeGreaterThan(0);
    for (const q of r.quotes) expect(PROVIDER_ARTICLE.text).toContain(q);
  });

  it("asks for information when the article addresses a role nothing is known about", async () => {
    const r = await check({ article: DEPLOYER_ARTICLE });
    expect(r.state).toBe("needs_info");
    expect(r.reason).toContain("deployer");
  });

  it("does not apply when a fact says the company does not hold the addressed role", async () => {
    const r = await check({ article: DEPLOYER_ARTICLE, regulationFacts: [PROVIDER_VIA_XRAY, NOT_DEPLOYER] });
    expect(r.state).toBe("does_not_apply");
    expect(r.citedFactIds).toContain("rf-deployer");
  });

  it("does not apply to any article when the company is not in scope of the regulation", async () => {
    const r = await check({ article: PROVIDER_ARTICLE, regulationFacts: [OUT_OF_SCOPE] });
    expect(r.state).toBe("does_not_apply");
    expect(r.citedFactIds).toEqual(["rf-scope"]);
    expect(r.reason).toContain("not in scope");
  });

  it("applies a scope article as context, without a duty of its own", async () => {
    const r = await check({
      article: article("Article 2", "Scope", "This Regulation applies to providers placing AI systems on the market in the Union."),
      regulationFacts: [IN_SCOPE, PROVIDER_VIA_XRAY],
    });
    expect(r.nature).toBe("scope_or_definition");
    expect(r.state).toBe("applies");
    expect(r.addressee).toBe("");
    expect(r.citedFactIds).toEqual(["rf-inscope"]);
  });

  it("applies a definitions article as context", async () => {
    const r = await check({ article: article("Article 3", "Definitions", "For the purposes of this Regulation: a provider develops an AI system.") });
    expect(r.nature).toBe("scope_or_definition");
    expect(r.state).toBe("applies");
  });

  it("does not apply a final provision, which is about the act and not about a company", async () => {
    const r = await check({ article: article("Article 113", "Entry into force and application", "This Regulation shall enter into force on the twentieth day following that of its publication.") });
    expect(r.nature).toBe("final_provision");
    expect(r.state).toBe("does_not_apply");
    expect(r.addressee).toBe("the legislator");
  });

  it("does not apply an article that only organises the work of public bodies", async () => {
    const r = await check({
      article: article("Article 28", "Notifying authorities", "Each Member State shall designate or establish at least one notifying authority responsible for setting up and carrying out the necessary procedures."),
    });
    expect(r.nature).toBe("procedure_of_others");
    expect(r.state).toBe("does_not_apply");
    expect(r.addressee).toBe("public bodies");
    expect(r.confidence).toBe("high");
  });

  describe("general-purpose AI models", () => {
    const gpai = article("Article 53", "Obligations for providers of general-purpose AI models", "Providers of general-purpose AI models shall draw up technical documentation.");

    it("does not apply when a fact says the company develops no such model", async () => {
      const r = await check({ article: gpai, facts: [companyFact("f-gpai", "The company does not develop general-purpose AI models.")] });
      expect(r.state).toBe("does_not_apply");
      expect(r.confidence).toBe("high");
      expect(r.citedFactIds).toEqual(["f-gpai"]);
    });

    it("asks one question when nothing is known", async () => {
      const r = await check({ article: gpai });
      expect(r.state).toBe("needs_info");
      expect(r.openQuestions).toHaveLength(1);
    });
  });
});

// ------------------------------------------------------------ S3: business-unit check

describe("unit_check", () => {
  const xray = { unitId: "u-xray", name: "Diagnostic X-ray", kind: "unit", facts: [] as FactIn[] };
  const tomography = { unitId: "u-ct", name: "Computed Tomography", kind: "unit", facts: [] as FactIn[] };
  const group = { unitId: "group", name: "Group functions", kind: "group", facts: [] as FactIn[] };

  const check = async (over: Partial<UnitCheckIn> = {}) => {
    const input: UnitCheckIn = {
      regulation, company: COMPANY, article: PROVIDER_ARTICLE, nature: "obligation", companyReason: "",
      regulationFacts: [PROVIDER_VIA_XRAY], units: [xray, tomography, group], ...over,
    };
    const result = UnitCheckResult.parse(await run("unit_check", input));
    return Object.fromEntries(result.units.map((u) => [u.unitId, u]));
  };

  it("returns one answer for every unit it is given", async () => {
    const byId = await check();
    expect(Object.keys(byId).sort()).toEqual(["group", "u-ct", "u-xray"]);
  });

  it("does not apply to a unit through which the company does not hold the addressed role", async () => {
    const byId = await check();
    expect(byId["u-ct"]!.state).toBe("does_not_apply");
    expect(byId["u-ct"]!.confidence).toBe("high");
    expect(byId["u-ct"]!.citedFactIds).toContain("rf-provider");
  });

  it("asks for the device class when the article is about high-risk systems and no fact gives it", async () => {
    const byId = await check();
    expect(byId["u-xray"]!.state).toBe("needs_info");
    expect(byId["u-xray"]!.openQuestions).toHaveLength(1);
    expect(byId["u-xray"]!.openQuestions[0]!.question).toContain("Diagnostic X-ray");
  });

  it("applies to the unit once its device class is known", async () => {
    const classFact = companyFact("f-class", "The software is a Class IIb medical device.", "u-xray", "Diagnostic X-ray");
    const byId = await check({ units: [{ ...xray, facts: [classFact] }, tomography, group] });
    expect(byId["u-xray"]!.state).toBe("applies");
    expect(byId["u-xray"]!.citedFactIds).toContain("f-class");
  });

  it("does not apply to a unit without AI when the article is about AI systems", async () => {
    const noAi = companyFact("f-noai", "The unit's portfolio contains no AI function.", "u-xray", "Diagnostic X-ray");
    const byId = await check({ units: [{ ...xray, facts: [noAi] }, tomography, group] });
    expect(byId["u-xray"]!.state).toBe("does_not_apply");
    expect(byId["u-xray"]!.citedFactIds).toEqual(["f-noai"]);
  });

  it("leaves the company-level node out of a duty that attaches to products", async () => {
    const byId = await check();
    expect(byId["group"]!.state).toBe("does_not_apply");
  });

  it("applies a scope article only to the units the regulation facts reach", async () => {
    const byId = await check({ article: article("Article 2", "Scope", "This Regulation applies to providers placing AI systems on the market."), nature: "scope_or_definition" });
    expect(byId["u-xray"]!.state).toBe("applies");
    expect(byId["u-ct"]!.state).toBe("does_not_apply");
  });
});

// ------------------------------------------------------------ S4: function and process check

describe("branch_check", () => {
  const RISK_ARTICLE = article("Article 9", "Risk management system", "Providers shall establish a risk management system.");
  const functions: BranchCheckIn["functions"] = [
    {
      functionId: "f-q", key: "quality", name: "Quality",
      processes: [
        { processId: "QM1", name: "Risk management", description: "Identify, analyse and control the risks of the product." },
        { processId: "QM2", name: "Audits", description: "Internal audits of the quality system." },
      ],
    },
    { functionId: "f-rd", key: "rd", name: "R&D", processes: [{ processId: "PD1", name: "Design control", description: "Plan and review design work." }] },
    { functionId: "f-ra", key: "ra", name: "Regulatory Affairs", processes: [{ processId: "RA1", name: "Regulatory strategy", description: "Track and plan for new regulations." }] },
    { functionId: "f-people", key: "people", name: "People", processes: [{ processId: "HR1", name: "Hiring", description: "Recruit staff." }] },
  ];

  const check = async (over: Partial<BranchCheckIn> = {}) => {
    const input: BranchCheckIn = { regulation, company: COMPANY, article: RISK_ARTICLE, nature: "obligation", unitName: "Diagnostic X-ray", unitKind: "unit", functions, forcedFunctionIds: [], ...over };
    const result = BranchCheckResult.parse(await run("branch_check", input));
    return Object.fromEntries(result.functions.map((f) => [f.functionId, f]));
  };

  it("makes the functions that own the topic responsible, and the best match the lead", async () => {
    const byId = await check();
    expect(byId["f-q"]).toMatchObject({ state: "responsible", lead: true });
    expect(byId["f-rd"]).toMatchObject({ state: "responsible", lead: false });
    expect(byId["f-ra"]!.state).toBe("not_responsible");
    expect(byId["f-people"]!.state).toBe("not_responsible");
  });

  it("names only the processes that cover the topic", async () => {
    const byId = await check();
    expect(byId["f-q"]!.processes.map((p) => p.processId)).toEqual(["QM1"]);
  });

  it("answers for every function it is given", async () => {
    expect(Object.keys(await check()).sort()).toEqual(["f-people", "f-q", "f-ra", "f-rd"]);
  });

  it("explains the verdict for each function, not with one shared sentence", async () => {
    const byId = await check();
    expect(byId["f-q"]!.reason).toContain("Quality");
    expect(byId["f-rd"]!.reason).toContain("R&D");
    expect(byId["f-ra"]!.reason).toContain("Regulatory Affairs");
    expect(byId["f-people"]!.reason).toContain("People");
    expect(new Set(Object.values(byId).map((f) => f.reason)).size).toBe(4);
  });

  it("keeps a function a reviewer has decided is responsible", async () => {
    const byId = await check({ forcedFunctionIds: ["f-people"] });
    expect(byId["f-people"]).toMatchObject({ state: "responsible", lead: false });
  });

  it("gives a scope article to the function that tracks regulations", async () => {
    const byId = await check({ nature: "scope_or_definition" });
    expect(byId["f-ra"]).toMatchObject({ state: "responsible", lead: true, confidence: "high" });
    expect(byId["f-q"]!.state).toBe("not_responsible");
  });

  it("falls back to the tracking function, with low confidence, when no topic is recognised", async () => {
    const byId = await check({ article: article("Article 99", "Miscellaneous", "Lorem ipsum dolor sit amet.") });
    expect(byId["f-ra"]).toMatchObject({ state: "responsible", lead: true, confidence: "low" });
  });
});

// ------------------------------------------------------------ S1: how the company falls under the regulation

describe("regulation_facts", () => {
  const scopeArticle = article("Article 2", "Scope", "This Regulation applies to providers placing AI systems on the market in the Union.");
  const definitions = article("Article 3", "Definitions", "For the purposes of this Regulation: a provider develops an AI system; a deployer uses an AI system under its authority; an importer places on the market an AI system.");
  const facts: FactIn[] = [
    companyFact("c1", "Royal Philips is established in the Netherlands."),
    companyFact("c2", "Diagnostic X-ray places imaging systems on the EU market.", "u-xray", "Diagnostic X-ray"),
    companyFact("c3", "The imaging software of Diagnostic X-ray includes AI-based reconstruction.", "u-xray", "Diagnostic X-ray"),
    companyFact("c4", "Royal Philips uses AI tools internally for HR screening."),
  ];

  const derive = async (over: Partial<RegulationFactsIn> = {}) => {
    const input: RegulationFactsIn = {
      regulation, company: COMPANY, articles: [scopeArticle, definitions],
      units: [{ name: "Diagnostic X-ray", kind: "unit" }], facts, keptFacts: [], ...over,
    };
    return RegulationFacts.parse(await run("regulation_facts", input));
  };

  it("states that the company is in scope, from the facts that bring it under the regulation", async () => {
    const r = await derive();
    const scope = r.facts.find((f) => f.statement.includes("is in scope"));
    expect(scope).toBeDefined();
    expect(scope!.articleRef).toBe("Article 2");
    expect(scope!.basedOnFactIds).toEqual(["c1", "c2", "c3", "c4"]);
  });

  it("states each role the definitions name and the facts settle, with the units it is held through", async () => {
    const statements = (await derive()).facts.map((f) => f.statement);
    expect(statements.some((s) => s.includes("is a provider through Diagnostic X-ray"))).toBe(true);
    expect(statements.some((s) => s.includes("is a deployer at company level"))).toBe(true);
  });

  it("asks where a role is named in the definitions but nothing settles it", async () => {
    const r = await derive();
    expect(r.openQuestions).toHaveLength(1);
    expect(r.openQuestions[0]!.question).toContain("importer");
  });

  it("writes statements that the mock reads back into the tags it decided from", async () => {
    const tagsOf = (await derive()).facts.map((f) => tagFact(f.statement, true));
    expect(tagsOf).toContainEqual(["in-scope"]);
    expect(tagsOf).toContainEqual(["role:provider"]);
    expect(tagsOf).toContainEqual(["role:deployer"]);
  });

  it("does not restate what a person has settled", async () => {
    const kept = regFact("kept-scope", "Under the EU AI Act, Royal Philips is in scope: confirmed by Regulatory Affairs.");
    const r = await derive({ keptFacts: [kept] });
    expect(r.facts.some((f) => f.statement.includes("is in scope"))).toBe(false);
    expect(r.facts.some((f) => f.statement.includes("is a provider"))).toBe(true);
  });

  it("asks instead of stating scope when the facts do not say what the company places on the market", async () => {
    const r = await derive({ facts: [facts[0]!] });
    expect(r.facts.some((f) => f.statement.includes("is in scope"))).toBe(false);
    expect(r.openQuestions.length).toBeGreaterThan(0);
  });
});

// ------------------------------------------------------------ S0: company structure file

describe("structure_extraction", () => {
  const read = async (text: string) => StructureExtraction.parse(await run("structure_extraction", { documentName: "structure.md", text }));

  it("reads source, company, group, segments, businesses, units with aliases and product lines, and facts", async () => {
    const r = await read([
      "# Company structure: Royal Philips",
      "> Source: Philips Annual Report 2025",
      "",
      "| Level | Name | Note |",
      "|---|---|---|",
      "| Company | Royal Philips | Koninklijke Philips N.V. |",
      "| Group | Group functions | Serve all segments |",
      "| Segment | Connected Care | |",
      "",
      "| Segment | Business | Business unit | Aliases | Product lines |",
      "|---|---|---|---|---|",
      "| Connected Care | Monitoring | Hospital Patient Monitoring | HPM | Bedside monitors; Central monitoring |",
      "| Connected Care | Sleep & Respiratory Care | | | |",
      "",
      "## Facts: Company",
      "- Royal Philips is established in the Netherlands.",
    ].join("\n"));
    expect(r.source).toBe("Philips Annual Report 2025");
    expect(r.company).toEqual({ name: "Royal Philips", note: "Koninklijke Philips N.V." });
    expect(r.group).toEqual({ name: "Group functions", note: "Serve all segments" });
    expect(r.segments).toEqual([{ name: "Connected Care", note: "" }]);
    expect(r.businesses.map((b) => b.name)).toEqual(["Monitoring", "Sleep & Respiratory Care"]);
    expect(r.units).toEqual([{
      segment: "Connected Care", business: "Monitoring", name: "Hospital Patient Monitoring",
      aliases: ["HPM"], productLines: ["Bedside monitors", "Central monitoring"],
    }]);
    expect(r.facts).toEqual([{ statement: "Royal Philips is established in the Netherlands." }]);
  });

  it("keeps a business that has no unit, and lists a business once however many units it has", async () => {
    const r = await read([
      "| Segment | Business | Business unit | Aliases | Product lines |",
      "|---|---|---|---|---|",
      "| A | B | U1 | | |",
      "| A | B | U2 | | |",
    ].join("\n"));
    expect(r.businesses).toEqual([{ segment: "A", name: "B" }]);
    expect(r.units.map((u) => u.name)).toEqual(["U1", "U2"]);
  });

  it("returns an empty company name, and nothing else, for text with no structure", async () => {
    const r = await read("Just a paragraph.");
    expect(r.company.name).toBe("");
    expect(r.units).toEqual([]);
    expect(r.facts).toEqual([]);
  });
});

// ------------------------------------------------------------ S0: organisation documents

describe("org_extraction", () => {
  const extract = async (text: string, knownUnits = ["Diagnostic X-ray", "Computed Tomography"]) => {
    const input: OrgExtractionIn = { documentName: "test.md", text, knownUnits };
    return OrgExtraction.parse(await run("org_extraction", input));
  };

  it("reads company facts and unit facts from their sections, with the quote they come from", async () => {
    const r = await extract([
      "# Facts: Company",
      "- Royal Philips is established in the Netherlands.",
      "",
      "# Facts: Diagnostic X-ray",
      "- The unit places imaging systems on the EU market.",
    ].join("\n"));
    expect(r.facts).toEqual([
      { unit: null, statement: "Royal Philips is established in the Netherlands.", quote: "Royal Philips is established in the Netherlands." },
      { unit: "Diagnostic X-ray", statement: "The unit places imaging systems on the EU market.", quote: "The unit places imaging systems on the EU market." },
    ]);
  });

  it("skips facts under a unit it does not know", async () => {
    const r = await extract("# Facts: Atlantis\n- Something about a unit that does not exist.");
    expect(r.facts).toEqual([]);
  });

  it("reads functions from a table, for known units only", async () => {
    const r = await extract([
      "| Business unit | Function | Owner |",
      "|---|---|---|",
      "| Diagnostic X-ray | R&D | Anita Rao |",
      "| Atlantis | Quality | Nobody |",
    ].join("\n"));
    expect(r.functions).toHaveLength(1);
    expect(r.functions[0]).toMatchObject({ unit: "Diagnostic X-ray", name: "R&D", owner: "Anita Rao" });
  });

  it("matches unit names without regard to case", async () => {
    const r = await extract("# Facts: diagnostic x-ray\n- The unit has a fact.");
    expect(r.facts[0]!.unit).toBe("Diagnostic X-ray");
  });

  it("reads processes and SOPs", async () => {
    const r = await extract([
      "| Process code | Process | Group | Owner function | Description |",
      "|---|---|---|---|---|",
      "| QM1 | Risk management | Quality | Quality | Control risks. |",
      "",
      "| SOP code | Title | Process code |",
      "|---|---|---|",
      "| SOP-001 | Risk management procedure | QM1 |",
    ].join("\n"));
    expect(r.processes).toHaveLength(1);
    expect(r.processes[0]).toMatchObject({ code: "QM1", name: "Risk management", ownerFunction: "Quality" });
    expect(r.sops).toEqual([expect.objectContaining({ code: "SOP-001", processCode: "QM1" })]);
  });

  it("returns an empty, valid answer for text with nothing in it", async () => {
    expect(await extract("Just a paragraph.")).toEqual({ productLines: [], functions: [], processes: [], sops: [], facts: [] });
  });
});

// ------------------------------------------------------------ S5, S6: templates

describe("handoff_scope", () => {
  it("names the process, the units and the articles", async () => {
    const input: HandoffScopeIn = {
      regulation, company: COMPANY, scopeName: "Diagnosis & Treatment",
      process: { id: "QM1", name: "Risk management", description: "Control risks." },
      units: ["Diagnostic X-ray", "Computed Tomography"],
      articles: [{ label: "Article 9", title: "Risk management system", reason: "" }, { label: "Article 10", title: "Data", reason: "" }],
    };
    const { processScope } = HandoffScope.parse(await run("handoff_scope", input));
    for (const part of ["QM1", "Risk management", "Diagnostic X-ray", "Computed Tomography", "Article 9, Article 10", "EU AI Act"]) {
      expect(processScope).toContain(part);
    }
  });
});

describe("notification", () => {
  const draft = async (over: Partial<NotificationIn> = {}) => {
    const input: NotificationIn = {
      regulation, sender: "David", owner: "Anita Rao", functionName: "R&D", unitName: "Diagnostic X-ray",
      items: [
        { label: "Article 9", title: "Risk management system", lead: true, processes: ["QM1 Risk management"] },
        { label: "Article 10", title: "Data and data governance", lead: false, processes: [] },
      ],
      questions: [], ...over,
    };
    return NotificationDraft.parse(await run("notification", input));
  };

  it("separates the articles the owner leads on from those they contribute to", async () => {
    const { subject, body } = await draft();
    expect(subject).toContain("EU AI Act");
    expect(body).toContain("You lead on:");
    expect(body).toContain("You contribute to:");
    expect(body.startsWith("Anita Rao,")).toBe(true);
    expect(body.trimEnd().endsWith("David")).toBe(true);
    expect(body).toContain("2 articles concern");
  });

  it("leaves out a section that has nothing in it", async () => {
    const { body } = await draft({ items: [{ label: "Article 9", title: "Risk management system", lead: true, processes: [] }] });
    expect(body).toContain("1 article concerns");
    expect(body).toContain("You lead on:");
    expect(body).not.toContain("You contribute to:");
    expect(body).not.toContain("Open questions");
  });

  it("lists the open questions when there are some", async () => {
    const { body } = await draft({ questions: ["Which MDR class does the software have?"] });
    expect(body).toContain("Open questions for you:");
    expect(body).toContain("Which MDR class does the software have?");
  });
});
