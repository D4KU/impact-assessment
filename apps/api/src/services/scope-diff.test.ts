import { describe, expect, it } from "vitest";
import { tagFact } from "../llm/providers/mock-knowledge";
import { diffDerived, scopeOutdated, S1_TAGS, touchesS1 } from "./scope-diff";

const CHECK_AT = new Date("2026-12-08T08:00:00Z");
const AFTER = new Date("2026-12-08T09:00:00Z");
const BEFORE = new Date("2026-12-08T07:00:00Z");

const fact = (tags: string[], updatedAt: Date, source: unknown = { type: "answer" }) => ({ tags, source, updatedAt });

// ------------------------------------------------------------ gate 1: only re-derive for a fact S1 reads

describe("touchesS1", () => {
  it("reads a fact that says where the company stands on the market", () => {
    expect(touchesS1({ tags: tagFact("Diagnostic X-ray places imaging systems on the EU market.") })).toBe(true);
  });

  it("reads the answer to a question S1 asks itself", () => {
    // "Does any unit act as importer? Answer: No." is tagged "not:imports", which settles a category
    expect(touchesS1({ tags: tagFact("Does any unit act as importer? Answer: No.") })).toBe(true);
  });

  it("does not read a fact only an article check uses", () => {
    expect(touchesS1({ tags: tagFact("The company does not develop general-purpose AI models.") })).toBe(false); // S2 reads it
    expect(touchesS1({ tags: tagFact("The unit trains models on patient data.") })).toBe(false); // S4 topics read it
  });

  it("does not read a fact with no tags at all", () => {
    expect(tagFact("The canteen opens at noon.")).toEqual([]);
    expect(touchesS1({ tags: [] })).toBe(false);
  });

  it("covers exactly the tags the S1 derivation acts on", () => {
    // a guard: changing what S1 reads (mock-steps/regulation-facts.ts) is a decision, not a drift
    expect([...S1_TAGS].sort()).toEqual([
      "ai-in-product", "authorised-rep", "device-class", "distributes", "eu-established",
      "imports", "manufacturer", "not:distributes", "not:imports", "places-on-eu-market",
      "uses-ai-internally",
    ]);
  });
});

describe("scopeOutdated", () => {
  const derived = fact([], BEFORE, { type: "regulation", ref: "Article 3" }); // written by the model last time
  const corrected = fact([], BEFORE, { type: "regulation", ref: "Article 3", editedBy: "Anita Rao" }); // corrected by a person

  it("is out of date when a fact S1 reads was added after the last derivation", () => {
    const established = fact(tagFact("Royal Philips is established in the Netherlands."), AFTER);
    expect(scopeOutdated(CHECK_AT, [established], [derived, corrected])).toBe(true);
  });

  it("is out of date when a person corrected one of the statements S1 derived", () => {
    const justCorrected = fact([], AFTER, { type: "regulation", ref: "Article 3", editedBy: "Anita Rao" });
    expect(scopeOutdated(CHECK_AT, [], [derived, justCorrected])).toBe(true);
  });

  it("is out of date when a person edited a company fact, whatever it is tagged now", () => {
    const editedFact = fact([], AFTER, { type: "answer", editedBy: "Anita Rao" }); // the edit may have taken the tags S1 read off it
    expect(scopeOutdated(CHECK_AT, [editedFact], [derived])).toBe(true);
  });

  it("stays current when the only new facts are ones S1 does not read", () => {
    const noTags = fact([], AFTER, { type: "answer", question: "What does the unit's process description say?" }); // no tags: nothing to conclude
    const gpai = fact(tagFact("The company does not develop general-purpose AI models."), AFTER); // S2 reads it, not S1
    expect(scopeOutdated(CHECK_AT, [noTags, gpai], [derived, corrected])).toBe(false);
  });

  it("stays current when nothing changed since the last derivation", () => {
    const market = fact(tagFact("Diagnostic X-ray places imaging systems on the EU market."), BEFORE);
    expect(scopeOutdated(CHECK_AT, [market], [derived, corrected])).toBe(false);
    expect(scopeOutdated(CHECK_AT, [], [derived, corrected])).toBe(false);
  });
});

// ------------------------------------------------------------ gate 2: compare statements before replacing

/** Statements the way the S1 step writes them. */
const PROVIDER = "Under the EU AI Act, Royal Philips is a provider through Diagnostic X-ray: this unit places products with AI functions on the EU market under the company's name.";
const DEPLOYER = "Under the EU AI Act, Royal Philips is a deployer at company level: it uses AI systems internally under its own authority.";
const IN_SCOPE = "Under the EU AI Act, Royal Philips is in scope: it is established in the Union, and its units place products with AI functions on the EU market.";
const IMPORTER = "Under the EU AI Act, Royal Philips is an importer at company level: a company fact states that it imports third-party products.";

const stored = [
  { id: "F-28", statement: PROVIDER, articleRef: "Article 3" },
  { id: "F-29", statement: DEPLOYER, articleRef: "Article 3" },
  { id: "F-31", statement: IN_SCOPE, articleRef: "Article 2" },
];
const units = ["Diagnostic X-ray", "Computed Tomography"];
const w = (statement: string, articleRef = "Article 3") => ({ statement, articleRef, basedOnFactIds: ["c1"] });
const inScope = w(IN_SCOPE, "Article 2");

describe("diffDerived", () => {
  it("replaces nothing when the model returns the same statements", () => {
    expect(diffDerived([w(PROVIDER), w(DEPLOYER), inScope], stored, [], units)).toEqual({ gone: [], fresh: [] });
  });

  it("replaces nothing when the model only words the same statements differently", () => {
    const reworded = [
      w("Under the EU AI Act, Royal Philips is a provider via Diagnostic X-ray: this unit places AI-enabled products on the Union market under its own name."),
      w("Under the EU AI Act, Royal Philips acts as a deployer at company level: it uses AI systems internally."),
      w("Under the EU AI Act, Royal Philips falls in scope: it is established in the Union and its units place AI systems on the EU market.", "Article 2"),
    ];
    // the stored rows and their ids survive a re-run of a non-deterministic model
    expect(diffDerived(reworded, stored, [], units)).toEqual({ gone: [], fresh: [] });
  });

  it("writes a statement that says something new", () => {
    const r = diffDerived([w(PROVIDER), w(DEPLOYER), inScope, w(IMPORTER)], stored, [], units);
    expect(r.gone).toEqual([]);
    expect(r.fresh.map((f) => f.statement)).toEqual([IMPORTER]);
  });

  it("deletes a statement that is no longer said, and keeps the rest", () => {
    const r = diffDerived([w(PROVIDER), w(DEPLOYER)], stored, [], units);
    expect(r.gone).toEqual(["F-31"]); // "in scope" is gone; the two role statements stay
    expect(r.fresh).toEqual([]);
  });

  it("replaces a statement whose classification changed", () => {
    const noLongerProvider = "Under the EU AI Act, Royal Philips is not a provider: no unit places products on the EU market under the company's name.";
    const r = diffDerived([w(noLongerProvider), w(DEPLOYER), inScope], stored, [], units);
    expect(r.gone).toEqual(["F-28"]);
    expect(r.fresh.map((f) => f.statement)).toEqual([noLongerProvider]);
  });

  it("replaces a statement that names a different unit", () => {
    const otherUnit = PROVIDER.replace("Diagnostic X-ray", "Computed Tomography");
    const r = diffDerived([w(otherUnit), w(DEPLOYER), inScope], stored, [], units);
    expect(r.gone).toEqual(["F-28"]);
    expect(r.fresh.map((f) => f.statement)).toEqual([otherUnit]);
  });

  it("replaces a statement nothing recognises by exact wording only", () => {
    const unrecognised = { id: "F-40", statement: "Under the EU AI Act, Royal Philips applies at company level.", articleRef: "" };
    const r = diffDerived([w("Under the EU AI Act, Royal Philips is assessed at company level.", "")], [unrecognised], [], units);
    expect(r.gone).toEqual(["F-40"]); // without a classification only the wording itself can match
    expect(r.fresh).toHaveLength(1);
  });

  it("never restates what a person wrote, and asks for one row per statement", () => {
    const personStatement = "Under the EU AI Act, Royal Philips is in scope: confirmed by Regulatory Affairs.";
    const r = diffDerived(
      [w(personStatement), w(personStatement), w(PROVIDER), w(DEPLOYER), inScope],
      stored, [{ statement: personStatement }], units,
    );
    expect(r).toEqual({ gone: [], fresh: [] });
  });
});
