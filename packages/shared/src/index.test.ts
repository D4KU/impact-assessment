import { describe, expect, it } from "vitest";
import { functionKey, PERSONAS, slug } from "./index";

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

describe("PERSONAS", () => {
  it("has exactly one lead, listed first, and unique ids", () => {
    expect(PERSONAS[0].role).toBe("lead");
    expect(PERSONAS.filter((p) => p.role === "lead")).toHaveLength(1);
    expect(new Set(PERSONAS.map((p) => p.id)).size).toBe(PERSONAS.length);
  });
});
