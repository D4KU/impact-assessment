import { describe, expect, it } from "vitest";
import { isAnswerDocument, parseAnswerDocument } from "./answers-import";

const doc = `# Answers to open questions

> Generated from the assessment on 2026-12-07: 3 answers across 2 sections.
> Each bullet is one established company fact.

## Company level

### Facts: Company

- Are any of the AI systems developed or used by the business units classified as 'high-risk AI systems' under Article 6(1) of the EU AI Act? Answer: Yes.

## Image Guided Therapy Systems

### Facts: Image Guided Therapy Systems

- Does the unit conduct testing in real world conditions as defined under Article 60 of the EU AI Act? Answer: No.
* Does the unit deploy high-risk AI systems in its internal operations? Answer: Yes
`;

describe("isAnswerDocument", () => {
  it("recognises the export by its title", () => {
    expect(isAnswerDocument(doc)).toBe(true);
    expect(isAnswerDocument("# Functions and owners\n\n| Function | Owner |")).toBe(false);
  });
});

describe("parseAnswerDocument", () => {
  it("reads every bullet with its section, question and answer, as written", () => {
    const { items, problems } = parseAnswerDocument(doc);
    expect(problems).toEqual([]);
    expect(items.map((i) => [i.section, i.answer])).toEqual([
      ["Company level", "Yes"],
      ["Image Guided Therapy Systems", "No"],
      ["Image Guided Therapy Systems", "Yes"],
    ]);
    expect(items[0]!.question).toBe("Are any of the AI systems developed or used by the business units classified as 'high-risk AI systems' under Article 6(1) of the EU AI Act?");
  });

  it("does not take the lines of the header or the ### headings for answers", () => {
    expect(parseAnswerDocument(doc).items).toHaveLength(3);
  });

  it("reads an older export that repeated the question in front of the answer", () => {
    const old = "# Answers to open questions\n\n## Group functions\n\n- Is it so? Answer: Is it so? No.\n";
    expect(parseAnswerDocument(old).items).toEqual([{ section: "Group functions", question: "Is it so?", answer: "No", line: 5 }]);
  });

  it("keeps a longer answer whole", () => {
    const text = "# Answers to open questions\n\n## Company level\n\n- Which class? Answer: Class IIb, with a notified body.\n";
    expect(parseAnswerDocument(text).items[0]!.answer).toBe("Class IIb, with a notified body");
  });

  it("reports what it cannot read, with the line", () => {
    const text = [
      "# Answers to open questions",
      "- Above any heading? Answer: Yes.",
      "## Company level",
      "- A bullet without an answer",
      "- An empty answer? Answer: ",
    ].join("\n");
    const { items, problems } = parseAnswerDocument(text);
    expect(items).toEqual([]);
    expect(problems).toHaveLength(3);
    expect(problems[0]).toMatch(/^Line 2: .*above the first/);
    expect(problems[1]).toMatch(/^Line 4: no "Answer:"/);
    expect(problems[2]).toMatch(/^Line 5: /);
  });

  it("reads Windows line endings", () => {
    const text = "# Answers to open questions\r\n\r\n## Company level\r\n\r\n- Is it so? Answer: Yes.\r\n";
    expect(parseAnswerDocument(text).items).toHaveLength(1);
  });
});
