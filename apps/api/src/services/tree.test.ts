import { describe, expect, it } from "vitest";
import type { Ctx } from "./context";
import { buildTree, hasOpenQuestion } from "./tree";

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

  it("can keep answered questions for the history and export", () => {
    const tree = buildTree(context(new Set([answer])), [companyOk, unitRow], { keepAnsweredQuestions: true });
    expect(tree.children[0]!.extra.openQuestions).toHaveLength(1);
  });
});
