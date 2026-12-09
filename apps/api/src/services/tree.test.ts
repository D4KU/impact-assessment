import { describe, expect, it } from "vitest";
import { questionKey } from "@hlia/shared";
import type { Actor } from "./access";
import type { Ctx } from "./context";
import { buildTree, hasOpenQuestion, letterForOwner, letterOf, verifiedBy } from "./tree";

const question = "Which MDR class does the software have?";
const answer = `${question}|u1`;

/** Only the parts of the context that buildTree reads. */
function context(answeredQuestions: Set<string>): Ctx {
  return {
    companyName: "Acme",
    units: [{ id: "u1", name: "Unit One", kind: "unit" }],
    answeredQuestions,
    facts: [],
    parentName: () => "",
    functionsOf: () => [],
    processesOf: () => [],
    sopsOf: () => [],
  } as unknown as Ctx;
}

/** Only the parts of the context that buildTree reads, with one function under u1. */
function functionContext(answeredQuestions: Set<string>): Ctx {
  return {
    companyName: "Acme",
    units: [{ id: "u1", name: "Unit One", kind: "unit" }],
    answeredQuestions,
    facts: [],
    parentName: () => "",
    functionsOf: () => [{ id: "ra", key: "ra", name: "Regulatory Affairs", ownerName: "Clara" }],
    processesOf: () => [],
    sopsOf: () => [],
  } as unknown as Ctx;
}

/** Only the parts of the context that buildTree reads, with RA and Quality under u1, both owned by Clara. */
function twoFunctionContext(answeredQuestions: Set<string>): Ctx {
  return {
    companyName: "Acme",
    units: [{ id: "u1", name: "Unit One", kind: "unit" }],
    answeredQuestions,
    facts: [],
    parentName: () => "",
    functionsOf: () => [
      { id: "ra", key: "ra", name: "Regulatory Affairs", ownerName: "Clara" },
      { id: "quality", key: "quality", name: "Quality", ownerName: "Clara" },
    ],
    processesOf: () => [],
    sopsOf: () => [],
  } as unknown as Ctx;
}

function verdict(key: string, extra: any, state = "needs_info"): any {
  return {
    key, aiState: state, aiBy: "model", aiReason: "The facts do not settle this.",
    humanState: null, humanBy: null, humanAt: null, humanComment: null,
    confidence: "medium", citedFactIds: [], stale: false, extra,
  };
}

const companyOk = verdict("company", {}, "applies");
const companyQuestion = verdict("company", { openQuestions: [{ question, askFunction: "Regulatory Affairs" }] });
const unitRow = verdict("u:u1", { openQuestions: [{ question, askFunction: "Regulatory Affairs" }] });

describe("questions in the tree", () => {
  it("hides a question once an answer fact exists, before the article is checked again", () => {
    const tree = buildTree(context(new Set([answer])), [companyOk, unitRow]);
    expect(tree.children[0]!.extra.openQuestions).toEqual([]);
    expect(hasOpenQuestion(tree)).toBe(false);
  });

  it("keeps a question while it has no answer", () => {
    const tree = buildTree(context(new Set()), [companyOk, unitRow]);
    expect(tree.children[0]!.extra.openQuestions).toHaveLength(1);
    expect(hasOpenQuestion(tree)).toBe(true);
  });

  it("matches an answer to its unit, not to the same wording elsewhere", () => {
    const tree = buildTree(context(new Set([answer])), [companyQuestion, unitRow]);
    expect(tree.extra.openQuestions).toHaveLength(1);
    expect(tree.children[0]!.extra.openQuestions).toEqual([]);
    expect(hasOpenQuestion(tree)).toBe(true);
  });

  it("answers every wording of a topic, not only the wording that was answered", () => {
    const answered = new Set([questionKey({ question, topic: "device-class" }, "u1")]);
    const reworded = verdict("u:u1", { openQuestions: [{ question: "What is the device class of the unit's software?", topic: "device-class", askFunction: "Regulatory Affairs" }] });
    const other = verdict("u:u1", { openQuestions: [{ question: "Does the unit import products?", topic: "imports-products", askFunction: "Regulatory Affairs" }] });
    expect(buildTree(context(answered), [companyOk, reworded]).children[0]!.extra.openQuestions).toEqual([]);
    expect(buildTree(context(answered), [companyOk, other]).children[0]!.extra.openQuestions).toHaveLength(1);
  });

  it("can keep answered questions for the history and export", () => {
    const tree = buildTree(context(new Set([answer])), [companyOk, unitRow], { keepAnsweredQuestions: true });
    expect(tree.children[0]!.extra.openQuestions).toHaveLength(1);
  });
});

describe("function-layer needs info", () => {
  const processQuestion = { question: "Does Regulatory Affairs have a process for conformity assessment?", topic: "regulatory-process-existence", askFunction: "ra" };
  const unitApplies = verdict("u:u1", {}, "applies");

  it("is resolved by an answer when all of its questions are answered", () => {
    const answered = new Set([questionKey(processQuestion, "u1")]);
    const tree = buildTree(functionContext(answered), [companyOk, unitApplies, verdict("f:ra", { openQuestions: [processQuestion] })]);
    const fn = tree.children[0]!.children[0]!;
    expect(fn.extra.openQuestions).toEqual([]);
    expect(fn.effective).toBe("applies");
  });

  it("stays needs info while a question is open or when the model attached none", () => {
    const open = buildTree(functionContext(new Set()), [companyOk, unitApplies, verdict("f:ra", { openQuestions: [processQuestion] })]);
    expect(open.children[0]!.children[0]!.effective).toBe("needs_info");
    const stranded = buildTree(functionContext(new Set()), [companyOk, unitApplies, verdict("f:ra", { openQuestions: [] })]);
    expect(stranded.children[0]!.children[0]!.effective).toBe("needs_info");
  });
});

describe("company and unit needs info once every question is answered", () => {
  const asked = { question, topic: "device-class", askFunction: "Regulatory Affairs" };

  it("takes a unit out of needs info at once and marks it as waiting for a re-check", () => {
    const answered = new Set([questionKey(asked, "u1")]);
    const tree = buildTree(context(answered), [companyOk, verdict("u:u1", { openQuestions: [asked] })]);
    const unit = tree.children[0]!;
    expect(unit.effective).toBe("unchecked");
    expect(unit.answered).toBe(true);
    expect(unit.ai?.state).toBe("needs_info"); // the stored model verdict is untouched
    expect(letterOf(tree)).toBe("-");
  });

  it("stays needs info while a question is open", () => {
    const tree = buildTree(context(new Set()), [companyOk, verdict("u:u1", { openQuestions: [asked] })]);
    expect(tree.children[0]!.effective).toBe("needs_info");
    expect(tree.children[0]!.answered).toBe(false);
    expect(letterOf(tree)).toBe("?");
  });

  it("does the same for the company row", () => {
    const tree = buildTree(context(new Set([questionKey(asked, null)])), [verdict("company", { openQuestions: [asked] })]);
    expect(tree.effective).toBe("unchecked");
    expect(tree.answered).toBe(true);
    expect(letterOf(tree)).toBe("-");
  });

  it("keeps the keepAnsweredQuestions view (history, export) as the model gave it", () => {
    const answered = new Set([questionKey(asked, "u1")]);
    const tree = buildTree(context(answered), [companyOk, verdict("u:u1", { openQuestions: [asked] })], { keepAnsweredQuestions: true });
    expect(tree.children[0]!.effective).toBe("needs_info");
    expect(tree.children[0]!.answered).toBe(false);
  });
});

describe("TOC letters", () => {
  const unitApplies = verdict("u:u1", {}, "applies");
  const clara: Actor = {
    id: "clara", name: "Clara Fischer", title: "", lead: false,
    functions: [
      { id: "ra", name: "Regulatory Affairs", unitId: "u1", unitName: "Unit One", group: false },
      { id: "quality", name: "Quality", unitId: "u1", unitName: "Unit One", group: false },
    ],
    functionIds: new Set(["ra", "quality"]),
    unitIds: new Set(["u1"]),
    unitName: null,
  };

  it("shows ? over A when any non-blocked row needs information", () => {
    const tree = buildTree(functionContext(new Set()), [companyOk, unitApplies, verdict("f:ra", {})]);
    expect(tree.children[0]!.children[0]!.effective).toBe("needs_info");
    expect(letterOf(tree)).toBe("?");
  });

  it("shows A when every row applies, even if another branch is unchecked", () => {
    const tree = buildTree(twoFunctionContext(new Set()), [companyOk, unitApplies, verdict("f:ra", {}, "applies")]);
    expect(tree.children[0]!.children[1]!.effective).toBe("unchecked");
    expect(letterOf(tree)).toBe("A");
  });

  it("shows ? over A for an owner when one of their functions needs information and another applies", () => {
    const tree = buildTree(twoFunctionContext(new Set()), [companyOk, unitApplies, verdict("f:ra", {}), verdict("f:quality", {}, "applies")]);
    expect(letterForOwner(tree, clara)).toBe("?");
  });

  it("shows A for an owner when all of their functions apply", () => {
    const tree = buildTree(twoFunctionContext(new Set()), [companyOk, unitApplies, verdict("f:ra", {}, "applies"), verdict("f:quality", {}, "applies")]);
    expect(letterForOwner(tree, clara)).toBe("A");
  });
});

describe("verifiedBy", () => {
  const at = new Date("2026-12-01T10:00:00Z"), later = new Date("2026-12-02T10:00:00Z");
  it("a version a person wrote is verified by them", () => {
    expect(verifiedBy({ by: "David", createdAt: at, decidedBy: null, decidedAt: null })).toEqual({ by: "David", at });
  });
  it("a model version a person accepted as a proposal is verified by whoever accepted it", () => {
    expect(verifiedBy({ by: "model", createdAt: at, decidedBy: "Anita", decidedAt: later })).toEqual({ by: "Anita", at: later });
  });
  it("a model version nobody accepted is not verified", () => {
    expect(verifiedBy({ by: "model", createdAt: at, decidedBy: null, decidedAt: null })).toBeNull();
  });
});
