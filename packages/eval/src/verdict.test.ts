import { describe, expect, it } from "vitest";
import { isDev, referenceVerdict } from "./verdict";
import { normaliseLabel } from "./reference";

describe("referenceVerdict", () => {
  it.each(["N/A", "n/a", "NA", "No", "Not applicable", "non-applicable", "Not"])("reads %j as not applicable", (raw) => {
    expect(referenceVerdict(raw)).toBe("NA");
  });

  it.each(["A", "Yes", "Applicable", "applicable ", "Partially", "partly", "In part"])("reads %j as applicable", (raw) => {
    expect(referenceVerdict(raw)).toBe("A");
  });

  it.each(["", "   ", "Maybe", "To be assessed", "Notes pending", "Annex"])("reads %j as neither", (raw) => {
    expect(referenceVerdict(raw)).toBe("other");
  });

  it("only looks at the start of the cell", () => {
    expect(referenceVerdict("Applicable, but not for medical devices")).toBe("A");
  });
});

describe("isDev", () => {
  it("is deterministic", () => {
    expect(isDev("Article 5")).toBe(isDev("Article 5"));
  });

  it("keeps known articles on their side of the split", () => {
    // worked out by hand from the hash: a change here means the dev and held-out sets have changed
    expect(isDev("Article 5")).toBe(true);
    expect(isDev("Article 1")).toBe(false);
  });

  it("puts roughly a third of the articles in the development split", () => {
    const labels = Array.from({ length: 113 }, (_, i) => `Article ${i + 1}`);
    const share = labels.filter(isDev).length / labels.length;
    expect(share).toBeGreaterThan(0.2);
    expect(share).toBeLessThan(0.5);
  });
});

describe("normaliseLabel", () => {
  it.each([
    ["Article 10", "Article 10"],
    ["Art. 10 - Data and data governance", "Article 10"],
    ["art 6", "Article 6"],
    ["ANNEX IV", "Annex IV"],
    ["Annex XIII - Criteria", "Annex XIII"],
  ])("turns %j into %j", (text, label) => {
    expect(normaliseLabel(text)).toBe(label);
  });

  it.each(["Chapter III", "Section 2", "", "Recital 12"])("gives no label for %j", (text) => {
    expect(normaliseLabel(text)).toBeNull();
  });
});
