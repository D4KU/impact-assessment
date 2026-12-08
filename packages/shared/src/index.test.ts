import { describe, expect, it } from "vitest";
import { functionKey, PERSONAS, questionKey, sameFunction, slug } from "./index";

describe("questionKey", () => {
  it("gives two wordings of one topic the same key for the same unit", () => {
    const a = questionKey({ question: "Which MDR class does the software have?", topic: "device-class" }, "u1");
    const b = questionKey({ question: "What is the classification of the unit's software?", topic: "Device Class" }, "u1");
    expect(a).toBe(b);
  });

  it("keeps the same topic apart for different units, and the company level apart from a unit", () => {
    const q = { question: "Is it?", topic: "device-class" };
    expect(questionKey(q, "u1")).not.toBe(questionKey(q, "u2"));
    expect(questionKey(q, null)).not.toBe(questionKey(q, "u1"));
  });

  it("falls back to the exact wording for a question without a topic", () => {
    expect(questionKey({ question: "Which MDR class?" }, "u1")).toBe("Which MDR class?|u1");
    expect(questionKey({ question: "Which MDR class?", topic: "" }, null)).toBe("Which MDR class?|");
  });
});

describe("slug", () => {
  it("makes lower-case ids", () => {
    expect(slug("Research & Development")).toBe("research-and-development");
    expect(slug("  Diagnostic X-ray  ")).toBe("diagnostic-x-ray");
  });
});

describe("functionKey", () => {
  it.each([
    ["R&D", "rd"],
    ["Research and Development", "rd"],
    ["Regulatory Affairs", "ra"],
    ["Quality", "quality"],
    ["Post-market surveillance", "pms"],
    ["Information Technology", "it"],
    ["Responsible AI Office", "rai"],
  ])("gives %j the key %j", (name, key) => {
    expect(functionKey(name)).toBe(key);
  });

  it("gives the same kind of function the same key in every unit", () => {
    expect(functionKey("R&D (Computed Tomography)")).toBe(functionKey("R&D"));
  });

  it("falls back to a slug for a function it does not know", () => {
    expect(functionKey("Finance")).toBe("finance");
  });
});

describe("sameFunction", () => {
  it.each([
    ["Regulatory Affairs", "ra"],
    ["regulatory-affairs", "ra"],
    ["Regulatory Affairs", "regulatory affairs"],
    ["Quality", "quality"],
    ["Product Management & Marketing", "marketing"],
    ["R&D", "rd"],
  ])("matches %j and %j", (a, b) => {
    expect(sameFunction(a, b)).toBe(true);
  });

  it("keeps different functions and a numbered duplicate apart", () => {
    expect(sameFunction("ra", "quality")).toBe(false);
    expect(sameFunction("ra", "ra-2")).toBe(false);
    expect(sameFunction(null, "ra")).toBe(false);
  });
});

describe("PERSONAS", () => {
  it("has exactly one lead, listed first, and unique ids", () => {
    expect(PERSONAS[0].role).toBe("lead");
    expect(PERSONAS.filter((p) => p.role === "lead")).toHaveLength(1);
    expect(new Set(PERSONAS.map((p) => p.id)).size).toBe(PERSONAS.length);
  });

  it("has one unit owner for IGT Systems", () => {
    const unitOwners = PERSONAS.filter((p) => p.role === "unit");
    expect(unitOwners).toHaveLength(1);
    expect(unitOwners[0]!.unit).toBe("Image Guided Therapy Systems");
  });
});
