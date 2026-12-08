import { describe, expect, it } from "vitest";
import { answeredTopics, canonicalTopic, cleanQuestions, MAX_QUESTIONS, questionsForFunction } from "./questions";

const q = (question: string, topic: string) => ({ question, topic, askFunction: null });

describe("canonicalTopic", () => {
  it("keeps a topic that is already in use", () => {
    expect(canonicalTopic("device-class", ["device-class", "imports-products"])).toBe("device-class");
  });

  it("writes a topic as a slug", () => {
    expect(canonicalTopic("Device Class", [])).toBe("device-class");
    expect(canonicalTopic("", ["device-class"])).toBe("");
    expect(canonicalTopic(undefined, [])).toBe("");
  });

  it("folds a longer or shorter wording of a topic into the one in use", () => {
    expect(canonicalTopic("article-5-prohibited-practices", ["prohibited-practices"])).toBe("prohibited-practices");
    expect(canonicalTopic("prohibited-practices", ["article-5-prohibited-practices"])).toBe("article-5-prohibited-practices");
    expect(canonicalTopic("device-class", ["device-class-and-notified-body"])).toBe("device-class-and-notified-body");
  });

  it("keeps apart topics that share only one word", () => {
    expect(canonicalTopic("ai-in-product", ["ai-in-service"])).toBe("ai-in-product");
    expect(canonicalTopic("high-risk-classification", ["high-risk-ai-systems"])).toBe("high-risk-classification");
  });

  it("gives the same answer whatever order the vocabulary comes in", () => {
    const a = canonicalTopic("alpha-beta", ["gamma-alpha-beta", "delta-alpha-beta"]);
    const b = canonicalTopic("alpha-beta", ["delta-alpha-beta", "gamma-alpha-beta"]);
    expect(a).toBe("delta-alpha-beta");
    expect(b).toBe(a);
  });
});

describe("cleanQuestions", () => {
  const vocabulary = ["prohibited-practices"];

  it("drops the questions of a verdict that is not needs_info", () => {
    expect(cleanQuestions([q("Is it so?", "a-topic")], { state: "applies", max: 1, vocabulary })).toEqual([]);
    expect(cleanQuestions([q("Is it so?", "a-topic")], { state: "does_not_apply", max: 1, vocabulary })).toEqual([]);
  });

  it("keeps them when needs_info, and when no state is given", () => {
    expect(cleanQuestions([q("Is it so?", "a-topic")], { state: "needs_info", max: 1, vocabulary })).toHaveLength(1);
    expect(cleanQuestions([q("Is it so?", "a-topic")], { max: 1, vocabulary })).toHaveLength(1);
  });

  it("keeps one question per topic, the first wording, and folds the topic into the one in use", () => {
    const out = cleanQuestions(
      [q("Do any units use prohibited practices?", "Prohibited Practices"), q("Is Article 5 touched by any unit?", "article-5-prohibited-practices")],
      { state: "needs_info", max: 5, vocabulary },
    );
    expect(out).toEqual([q("Do any units use prohibited practices?", "prohibited-practices")]);
  });

  it("keeps at most the number allowed", () => {
    const out = cleanQuestions([q("First?", "one-fact"), q("Second?", "two-facts"), q("Third?", "three-things")], { state: "needs_info", max: MAX_QUESTIONS.branch, vocabulary: [] });
    expect(out.map((x) => x.question)).toEqual(["First?", "Second?"]);
  });

  it("tells two questions without a topic apart by their wording, and drops an exact repeat", () => {
    const out = cleanQuestions([q("Is it A?", ""), q("is it a?", ""), q("Is it B?", "")], { max: 5, vocabulary: [] });
    expect(out.map((x) => x.question)).toEqual(["Is it A?", "Is it B?"]);
  });

  it("returns nothing for nothing", () => {
    expect(cleanQuestions(undefined, { state: "needs_info", max: 1, vocabulary: [] })).toEqual([]);
  });
});

describe("questionsForFunction", () => {
  const ask = (askFunction: string | null) => ({ question: "Does the function have a process?", topic: "process-existence", askFunction });

  it("attaches a branch question whether the model names the function by key, name or slug", () => {
    const listed = [ask("ra"), ask("Regulatory Affairs"), ask("regulatory-affairs"), ask("quality"), ask(null)];
    expect(questionsForFunction(listed, { name: "Regulatory Affairs", ref: "ra" })).toHaveLength(3);
  });

  it("does not attach another function's question", () => {
    expect(questionsForFunction([ask("quality")], { name: "Regulatory Affairs", ref: "ra" })).toEqual([]);
  });
});

describe("answeredTopics", () => {
  it("lists the topics of answer facts only", () => {
    const facts = [
      { source: { type: "answer", question: "Q?", topic: "Device Class" } },
      { source: { type: "answer", question: "Q?" } },
      { source: { type: "manual", topic: "ignored" } },
      { source: null },
    ];
    expect(answeredTopics(facts)).toEqual(["device-class"]);
  });
});
